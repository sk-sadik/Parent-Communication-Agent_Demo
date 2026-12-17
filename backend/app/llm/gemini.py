import json
from typing import Any

from app.config import settings
from app.llm.base import LLMProvider, LLMToolResponse, ToolCall


class GeminiProvider(LLMProvider):
    """Gemini implementation behind the provider-agnostic LLMProvider interface."""

    def __init__(self, api_key: str, model: str = "gemini-2.5-flash") -> None:
        from google import genai

        self._client = genai.Client(api_key=api_key)
        self._model = model

    def suggest_column_mapping(
        self,
        column_key: str,
        raw_header: str,
        sample_values: list[str],
        existing_attributes: list[dict[str, Any]],
    ) -> str | None:
        from google.genai import types

        attr_summary = [
            {
                "key": a["key"],
                "label": a["label"],
                "data_type": a["data_type"],
                "aliases": a.get("aliases", []),
            }
            for a in existing_attributes
        ]
        prompt = (
            "Match an uploaded spreadsheet column to one of the existing student attributes, "
            "or return null if it represents a genuinely new attribute.\n"
            f"Raw header: {raw_header!r}\n"
            f"Normalized key: {column_key!r}\n"
            f"Sample values: {sample_values[:5]!r}\n"
            f"Existing attributes: {json.dumps(attr_summary)}\n"
            'Respond ONLY with JSON: {"matched_key": "<key or null>"}. '
            'Never map "total marks" or "max marks" to "marks".'
        )
        try:
            resp = self._client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.0,
                ),
            )
            data = json.loads(resp.text or "{}")
            matched_key = data.get("matched_key")
            valid_keys = {a["key"] for a in existing_attributes}
            if isinstance(matched_key, str) and matched_key in valid_keys:
                return matched_key
            return None
        except Exception:
            return None

    def structure_pdf_lines(self, lines: list[str]) -> list[dict[str, str]]:
        from google.genai import types

        joined = "\n".join(lines[:200])
        prompt = (
            "Extract tabular student records from these PDF text lines.\n"
            'Return ONLY a JSON object: {"rows": [{"column_name": "value", ...}, ...]}.\n'
            "Use consistent column names across all rows and string values only.\n\n"
            f"{joined}"
        )
        try:
            resp = self._client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.0,
                ),
            )
            data = json.loads(resp.text or "{}")
            rows = data.get("rows", [])
            if not isinstance(rows, list):
                return []
            cleaned: list[dict[str, str]] = []
            for row in rows:
                if isinstance(row, dict):
                    cleaned.append({str(k): "" if v is None else str(v) for k, v in row.items()})
            return cleaned
        except Exception:
            return []

    def tool_call(
        self,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LLMToolResponse:
        from google.genai import types

        declarations = [
            types.FunctionDeclaration(
                name=t["name"],
                description=t["description"],
                parameters_json_schema=t["parameters"],
            )
            for t in tools
        ]
        tool_list: list[types.Tool] = []
        if declarations:
            tool_list.append(types.Tool(function_declarations=declarations))
        if settings.enable_web_search and not declarations:
            tool_list.append(types.Tool(google_search=types.GoogleSearch()))

        tool_config = (
            types.ToolConfig(
                function_calling_config=types.FunctionCallingConfig(
                    mode=types.FunctionCallingConfigMode.AUTO
                )
            )
            if declarations
            else None
        )

        contents: list[types.Content] = []
        for msg in messages:
            role = msg["role"]
            if role == "user":
                contents.append(types.Content(role="user", parts=[types.Part.from_text(text=msg["content"])]))
            elif role == "assistant":
                if msg.get("raw_parts"):
                    contents.append(types.Content(role="model", parts=list(msg["raw_parts"])))
                else:
                    parts: list[types.Part] = []
                    if msg.get("content"):
                        parts.append(types.Part.from_text(text=msg["content"]))
                    for tc in msg.get("tool_calls", []):
                        parts.append(
                            types.Part(
                                function_call=types.FunctionCall(
                                    name=tc["name"],
                                    args=tc.get("arguments", {}),
                                ),
                                thought_signature=tc.get("thought_signature"),
                            )
                        )
                    if parts:
                        contents.append(types.Content(role="model", parts=parts))
            elif role == "tool":
                contents.append(
                    types.Content(
                        role="user",
                        parts=[
                            types.Part.from_function_response(
                                name=msg["name"],
                                response={"result": msg["result"]},
                            )
                        ],
                    )
                )

        config = types.GenerateContentConfig(
            system_instruction=system_prompt,
            tools=tool_list if tool_list else None,
            tool_config=tool_config,
            temperature=0.2,
        )
        resp = self._client.models.generate_content(
            model=self._model,
            contents=contents,
            config=config,
        )

        out_calls: list[ToolCall] = []
        text_parts: list[str] = []
        raw_parts: list[Any] = []
        if resp.candidates and resp.candidates[0].content:
            raw_parts = list(resp.candidates[0].content.parts or [])
            for part in raw_parts:
                if getattr(part, "function_call", None):
                    fc = part.function_call
                    out_calls.append(
                        ToolCall(
                            id=getattr(fc, "id", None) or fc.name,
                            name=fc.name,
                            arguments=dict(fc.args or {}),
                            thought_signature=getattr(part, "thought_signature", None),
                        )
                    )
                elif getattr(part, "text", None) and not getattr(part, "thought", False):
                    text_parts.append(part.text)

        return LLMToolResponse(
            text="\n".join(text_parts).strip() if text_parts else None,
            tool_calls=out_calls,
            raw_parts=raw_parts or None,
        )


def get_llm_provider() -> LLMProvider | None:
    if settings.gemini_api_key and settings.gemini_api_key.strip():
        return GeminiProvider(api_key=settings.gemini_api_key.strip(), model=settings.gemini_model)
    return None

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]
    thought_signature: bytes | None = None


@dataclass
class LLMToolResponse:
    text: str | None = None
    tool_calls: list[ToolCall] = field(default_factory=list)
    raw_parts: list[Any] | None = None


class LLMProvider(ABC):
    """Provider-agnostic LLM interface for ingestion helpers and assistant tool-calling."""

    @abstractmethod
    def suggest_column_mapping(
        self,
        column_key: str,
        raw_header: str,
        sample_values: list[str],
        existing_attributes: list[dict[str, Any]],
    ) -> str | None:
        """Return an existing attribute key if the column maps to it, or None."""

    @abstractmethod
    def structure_pdf_lines(self, lines: list[str]) -> list[dict[str, str]]:
        """Convert unstructured PDF text lines into a list of row dicts."""

    @abstractmethod
    def tool_call(
        self,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LLMToolResponse:
        """Run one turn with messages + tool schemas, returning text or tool calls."""


class FakeProvider(LLMProvider):
    """Deterministic fake LLM provider for automated tests."""

    def __init__(
        self,
        column_suggestions: dict[str, str | None] | None = None,
        pdf_rows: list[dict[str, str]] | None = None,
        tool_responses: list[LLMToolResponse] | None = None,
        tool_responder: Callable[[str, list[dict[str, Any]], list[dict[str, Any]]], LLMToolResponse] | None = None,
    ) -> None:
        self.column_suggestions = column_suggestions or {}
        self.pdf_rows = pdf_rows or []
        self._tool_responses = list(tool_responses or [])
        self._tool_responder = tool_responder
        self.tool_call_history: list[dict[str, Any]] = []

    def suggest_column_mapping(
        self,
        column_key: str,
        raw_header: str,
        sample_values: list[str],
        existing_attributes: list[dict[str, Any]],
    ) -> str | None:
        if column_key in self.column_suggestions:
            return self.column_suggestions[column_key]
        return self.column_suggestions.get(raw_header)

    def structure_pdf_lines(self, lines: list[str]) -> list[dict[str, str]]:
        return list(self.pdf_rows)

    def tool_call(
        self,
        system_prompt: str,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
    ) -> LLMToolResponse:
        self.tool_call_history.append(
            {
                "system_prompt": system_prompt,
                "messages": list(messages),
                "tools": list(tools),
            }
        )
        if self._tool_responder is not None:
            return self._tool_responder(system_prompt, messages, tools)
        if self._tool_responses:
            return self._tool_responses.pop(0)
        return LLMToolResponse(text="No scripted response configured.")

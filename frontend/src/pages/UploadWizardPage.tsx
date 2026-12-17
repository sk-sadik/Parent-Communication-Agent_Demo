import { ChangeEvent, DragEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Upload as UploadIcon,
} from "lucide-react";
import {
  ApiError,
  UploadCommitResult,
  UploadPreview,
} from "../api/client";
import {
  useAttributes,
  useClasses,
  useCommitUpload,
  useCreateUploadPreview,
} from "../api/hooks";
import { StatusBadge } from "../components/StatusBadge";

const MAX_BYTES = 10 * 1024 * 1024;

export function UploadWizardPage() {
  const [searchParams] = useSearchParams();
  const classesQuery = useClasses();
  const attributesQuery = useAttributes();
  const createPreview = useCreateUploadPreview();
  const commitUpload = useCommitUpload();

  const classes = classesQuery.data ?? [];
  const attributes = attributesQuery.data?.items ?? [];

  const initialClassId = Number(searchParams.get("classId") || "");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [classId, setClassId] = useState<number>(
    Number.isFinite(initialClassId) && initialClassId > 0 ? initialClassId : 0
  );
  const [periodLabel, setPeriodLabel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [columnChoices, setColumnChoices] = useState<Record<string, string>>({});
  const [selectedUnmatched, setSelectedUnmatched] = useState<Record<number, boolean>>({});
  const [commitResult, setCommitResult] = useState<UploadCommitResult | null>(null);

  useEffect(() => {
    if (!classId && classes.length > 0) {
      setClassId(classes[0].id);
    }
  }, [classes, classId]);

  const validateAndSetFile = (candidate: File | null) => {
    if (!candidate) return;
    const lower = candidate.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".pdf")) {
      setError("Only .csv and .pdf files are supported.");
      return;
    }
    if (candidate.size > MAX_BYTES) {
      setError("File exceeds the 10 MB limit.");
      return;
    }
    setError(null);
    setFile(candidate);
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    validateAndSetFile(e.target.files?.[0] ?? null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    validateAndSetFile(e.dataTransfer.files?.[0] ?? null);
  };

  const handleAnalyze = async () => {
    if (!classId) {
      setError("Select a class before uploading.");
      return;
    }
    if (!file) {
      setError("Choose a CSV or PDF file to upload.");
      return;
    }
    setError(null);
    const formData = new FormData();
    formData.append("class_id", String(classId));
    if (periodLabel.trim()) {
      formData.append("period_label", periodLabel.trim());
    }
    formData.append("file", file);

    try {
      const data = await createPreview.mutateAsync(formData);
      setPreview(data);

      const initialChoices: Record<string, string> = {};
      for (const m of data.mappings) {
        initialChoices[m.column_key] = m.status === "new" ? "__new__" : m.target_attribute_key;
      }
      setColumnChoices(initialChoices);
      setSelectedUnmatched({});
      setStep(2);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to analyze uploaded file.");
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setError(null);

    const mapping_overrides: Record<string, string> = {};
    const ignored_columns: string[] = [];

    for (const m of preview.mappings) {
      const choice = columnChoices[m.column_key];
      if (choice === "__ignore__") {
        ignored_columns.push(m.column_key);
      } else if (choice === "__new__") {
        if (m.status !== "new") {
          mapping_overrides[m.column_key] = "__new__";
        }
      } else if (choice && choice !== m.target_attribute_key) {
        mapping_overrides[m.column_key] = choice;
      }
    }

    const create_unmatched_rows = preview.unmatched_rows
      .filter((u) => selectedUnmatched[u.row_number])
      .map((u) => ({
        row_number: u.row_number,
        student_code: u.student_code,
        full_name: u.full_name,
      }));

    try {
      const result = await commitUpload.mutateAsync({
        uploadId: preview.upload_id,
        mapping_overrides,
        ignored_columns,
        create_unmatched_rows,
      });
      setCommitResult(result);
      setStep(3);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Failed to commit upload.");
    }
  };

  const resetWizard = () => {
    setStep(1);
    setFile(null);
    setPreview(null);
    setCommitResult(null);
    setColumnChoices({});
    setSelectedUnmatched({});
    setError(null);
  };

  return (
    <div className="space-y-6">
      {/* 3-step stepper */}
      <div className="bg-white border border-[#E5E7EB] rounded-[6px] px-5 py-3 flex items-center gap-6 text-sm">
        {[
          { num: 1, label: "1. Select file" },
          { num: 2, label: "2. Review mappings" },
          { num: 3, label: "3. Summary" },
        ].map((item) => {
          const active = step === item.num;
          const done = step > item.num;
          return (
            <div key={item.num} className="flex items-center gap-2">
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold border ${
                  active
                    ? "bg-[#1F3A5F] text-white border-[#1F3A5F]"
                    : done
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-[#F7F8FA] text-gray-500 border-[#E5E7EB]"
                }`}
              >
                {done ? <Check size={16} strokeWidth={1.5} /> : item.num}
              </span>
              <span className={active ? "font-semibold text-[#1F2937]" : "text-gray-600"}>
                {item.label}
              </span>
            </div>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-[6px] px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 space-y-5 max-w-2xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="upload-class" className="block text-sm font-medium text-[#1F2937] mb-1">
                Class
              </label>
              <select
                id="upload-class"
                value={classId || ""}
                onChange={(e) => setClassId(Number(e.target.value))}
                className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
              >
                <option value="">Select class</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} {cls.section} ({cls.student_count} students)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="upload-period" className="block text-sm font-medium text-[#1F2937] mb-1">
                Period label (optional)
              </label>
              <input
                id="upload-period"
                type="text"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="Term 1"
                className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-[#1F2937] mb-1">
              Data file (CSV or text-based PDF, max 10 MB)
            </span>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`border border-dashed rounded-[6px] p-8 text-center transition-colors ${
                dragging
                  ? "border-[#1F3A5F] bg-[#1F3A5F]/5"
                  : "border-[#E5E7EB] bg-[#F7F8FA]"
              }`}
            >
              <div className="flex flex-col items-center gap-2">
                <UploadIcon size={20} strokeWidth={1.5} className="text-[#1F3A5F]" />
                {file ? (
                  <div className="text-sm font-medium text-[#1F2937]">
                    {file.name}{" "}
                    <span className="text-xs text-gray-500 tabular-nums">
                      ({(file.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                ) : (
                  <div className="text-sm text-gray-600">
                    Drag and drop a CSV or PDF file here, or choose from disk
                  </div>
                )}

                <label className="mt-2 h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50 cursor-pointer">
                  <FileSpreadsheet size={16} strokeWidth={1.5} />
                  <span>{file ? "Change file" : "Browse file"}</span>
                  <input
                    type="file"
                    accept=".csv,.pdf"
                    onChange={handleFileInput}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <Link
              to="/uploads"
              className="h-9 px-3 inline-flex items-center text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
            >
              Cancel
            </Link>
            <button
              type="button"
              disabled={createPreview.isPending}
              onClick={handleAnalyze}
              className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] disabled:opacity-60"
            >
              {createPreview.isPending ? "Analyzing..." : "Continue to review"}
            </button>
          </div>
        </div>
      )}

      {step === 2 && preview && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-[#1F2937]">{preview.filename}</div>
              <div className="text-xs text-gray-600 mt-0.5 tabular-nums">
                {preview.counts.matched_rows} of {preview.counts.total_rows} rows matched
                {" · "}
                {preview.counts.unmatched_rows} unmatched
                {" · "}
                {preview.counts.values_to_write} values to write
                {" · "}
                {preview.counts.new_attributes} new parameters
              </div>
            </div>
            {preview.period_label && (
              <span className="text-xs font-medium px-2.5 py-1 bg-[#F7F8FA] border border-[#E5E7EB] rounded-[4px]">
                Period: {preview.period_label}
              </span>
            )}
          </div>

          {preview.warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-[6px] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle size={16} strokeWidth={1.5} />
                <span>Warnings ({preview.warnings.length})</span>
              </div>
              <ul className="list-disc list-inside text-xs text-amber-900 space-y-0.5">
                {preview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Column mappings */}
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F7F8FA]">
              <h2 className="text-sm font-semibold text-[#1F2937]">Column mappings</h2>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">File column</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Inferred type</th>
                  <th className="py-2.5 px-4">Map to parameter</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {preview.mappings.map((m) => (
                  <tr key={m.column_key} className="h-11">
                    <td className="px-4 font-medium text-[#1F2937]">{m.raw_header}</td>
                    <td className="px-4">
                      <StatusBadge status={m.status} />
                    </td>
                    <td className="px-4 text-gray-600">{m.data_type}</td>
                    <td className="px-4">
                      <select
                        aria-label={`Mapping for ${m.raw_header}`}
                        value={columnChoices[m.column_key] ?? "__new__"}
                        onChange={(e) =>
                          setColumnChoices((prev) => ({
                            ...prev,
                            [m.column_key]: e.target.value,
                          }))
                        }
                        className="h-8 px-2.5 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
                      >
                        <option value="__new__">
                          Create new: {m.target_label} ({m.data_type})
                        </option>
                        <option value="__ignore__">Ignore column</option>
                        {attributes.map((a) => (
                          <option key={a.key} value={a.key}>
                            {a.label} ({a.data_type})
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Unmatched rows */}
          {preview.unmatched_rows.length > 0 && (
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F7F8FA] flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#1F2937]">
                    Unmatched rows ({preview.unmatched_rows.length})
                  </h2>
                  <p className="text-xs text-gray-600">
                    Select rows to create as new students in this class during commit.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const allSelected = preview.unmatched_rows.every(
                      (u) => selectedUnmatched[u.row_number]
                    );
                    const next: Record<number, boolean> = {};
                    for (const u of preview.unmatched_rows) {
                      next[u.row_number] = !allSelected;
                    }
                    setSelectedUnmatched(next);
                  }}
                  className="h-8 px-2.5 text-xs font-medium text-[#1F3A5F] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
                >
                  Toggle all
                </button>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-xs font-medium text-gray-600">
                    <th className="py-2 px-4 w-12">Create</th>
                    <th className="py-2 px-4">Row</th>
                    <th className="py-2 px-4">Student code</th>
                    <th className="py-2 px-4">Name</th>
                    <th className="py-2 px-4">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-sm">
                  {preview.unmatched_rows.map((u) => (
                    <tr key={u.row_number} className="h-10">
                      <td className="px-4">
                        <input
                          type="checkbox"
                          checked={!!selectedUnmatched[u.row_number]}
                          onChange={(e) =>
                            setSelectedUnmatched((prev) => ({
                              ...prev,
                              [u.row_number]: e.target.checked,
                            }))
                          }
                          aria-label={`Create student for row ${u.row_number}`}
                          className="accent-[#1F3A5F]"
                        />
                      </td>
                      <td className="px-4 tabular-nums text-gray-600">{u.row_number}</td>
                      <td className="px-4 tabular-nums font-medium">{u.student_code || "—"}</td>
                      <td className="px-4">{u.full_name || "—"}</td>
                      <td className="px-4 text-xs text-gray-600">{u.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Sample cleaned rows */}
          {preview.sample_rows.length > 0 && (
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
              <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F7F8FA]">
                <h2 className="text-sm font-semibold text-[#1F2937]">
                  Sample cleaned rows (first {preview.sample_rows.length})
                </h2>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-xs font-medium text-gray-600">
                    <th className="py-2 px-4">Code</th>
                    <th className="py-2 px-4">Name</th>
                    {preview.mappings.map((m) => (
                      <th key={m.column_key} className="py-2 px-4">
                        {m.target_label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-sm">
                  {preview.sample_rows.map((r) => (
                    <tr key={r.row_number} className="h-9">
                      <td className="px-4 tabular-nums font-medium">{r.student_code}</td>
                      <td className="px-4">{r.full_name}</td>
                      {preview.mappings.map((m) => (
                        <td key={m.column_key} className="px-4 tabular-nums text-gray-700">
                          {r.values[m.target_attribute_key] ?? "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-between items-center pt-2">
            <button
              type="button"
              onClick={resetWizard}
              className="h-9 px-3 text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
            >
              Start over
            </button>
            <button
              type="button"
              disabled={commitUpload.isPending}
              onClick={handleCommit}
              className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] disabled:opacity-60"
            >
              {commitUpload.isPending ? "Saving..." : "Confirm and save"}
            </button>
          </div>
        </div>
      )}

      {step === 3 && commitResult && (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 space-y-4 max-w-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1F2937]">Upload committed</h2>
            <StatusBadge status={commitResult.status} />
          </div>

          <dl className="grid grid-cols-2 gap-3 text-sm border-y border-[#E5E7EB] py-4">
            <div>
              <dt className="text-xs text-gray-500">Rows written</dt>
              <dd className="font-semibold text-[#1F2937] tabular-nums">
                {commitResult.rows_written}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Values written</dt>
              <dd className="font-semibold text-[#1F2937] tabular-nums">
                {commitResult.values_written}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">New parameters created</dt>
              <dd className="font-semibold text-[#1F2937] tabular-nums">
                {commitResult.attributes_created}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">New students created</dt>
              <dd className="font-semibold text-[#1F2937] tabular-nums">
                {commitResult.students_created}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/students?classId=${classId}`}
              className="h-9 px-4 inline-flex items-center text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
            >
              View students
            </Link>
            <Link
              to="/uploads"
              className="h-9 px-3 inline-flex items-center text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
            >
              Upload history
            </Link>
            <button
              type="button"
              onClick={resetWizard}
              className="h-9 px-3 text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
            >
              Upload another file
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

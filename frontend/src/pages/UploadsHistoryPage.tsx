import { useState } from "react";
import { Link } from "react-router-dom";
import { RotateCcw, Upload } from "lucide-react";
import { ApiError } from "../api/client";
import { useClasses, useUndoUpload, useUploads } from "../api/hooks";
import { TableSkeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { formatDateTime } from "../lib/format";

export function UploadsHistoryPage() {
  const [classIdFilter, setClassIdFilter] = useState<number | undefined>(undefined);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const classesQuery = useClasses();
  const uploadsQuery = useUploads(classIdFilter);
  const undoUpload = useUndoUpload();

  const classes = classesQuery.data ?? [];
  const uploads = uploadsQuery.data?.items ?? [];

  const handleUndo = async (uploadId: number, filename: string) => {
    setFeedback(null);
    setError(null);
    try {
      const res = await undoUpload.mutateAsync(uploadId);
      setFeedback(
        `Undid ${filename}: removed ${res.values_deleted} values, ` +
          `${res.attributes_deleted} created parameters, and ${res.students_deleted} created students.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : "Unable to undo upload.");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <label htmlFor="history-class" className="sr-only">
            Filter by class
          </label>
          <select
            id="history-class"
            value={classIdFilter ?? ""}
            onChange={(e) =>
              setClassIdFilter(e.target.value ? Number(e.target.value) : undefined)
            }
            className="h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
          >
            <option value="">All classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name} {cls.section}
              </option>
            ))}
          </select>
        </div>

        <Link
          to="/uploads/new"
          className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
        >
          <Upload size={16} strokeWidth={1.5} />
          <span>Upload data</span>
        </Link>
      </div>

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-[6px] px-4 py-2.5 text-sm text-emerald-900">
          {feedback}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-[6px] px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {uploadsQuery.isLoading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : uploadsQuery.isError ? (
        <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
          Unable to load upload history.
        </div>
      ) : uploads.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600 flex items-center justify-between">
          <span>No uploads recorded yet.</span>
          <Link
            to="/uploads/new"
            className="h-8 px-3 inline-flex items-center text-xs font-medium text-white bg-[#1F3A5F] rounded-[4px]"
          >
            Upload data
          </Link>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                <th className="py-2.5 px-4">File</th>
                <th className="py-2.5 px-4">Class</th>
                <th className="py-2.5 px-4">Period</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Rows written</th>
                <th className="py-2.5 px-4 text-right">Values written</th>
                <th className="py-2.5 px-4">Uploaded</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-sm">
              {uploads.map((u) => (
                <tr key={u.id} className="h-10 hover:bg-[#F7F8FA]">
                  <td className="px-4 font-medium text-[#1F2937]">{u.filename}</td>
                  <td className="px-4 text-gray-600">{u.class_name}</td>
                  <td className="px-4 text-gray-600">{u.period_label || "—"}</td>
                  <td className="px-4">
                    <StatusBadge status={u.status} />
                  </td>
                  <td className="px-4 text-right tabular-nums">
                    {u.commit_result?.rows_written ?? 0}
                  </td>
                  <td className="px-4 text-right tabular-nums">
                    {u.commit_result?.values_written ?? 0}
                  </td>
                  <td className="px-4 text-gray-600">{formatDateTime(u.created_at)}</td>
                  <td className="px-4 text-right">
                    {u.status === "committed" ? (
                      <button
                        type="button"
                        disabled={undoUpload.isPending}
                        onClick={() => handleUndo(u.id, u.filename)}
                        className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50 disabled:opacity-50"
                      >
                        <RotateCcw size={16} strokeWidth={1.5} />
                        <span>Undo</span>
                      </button>
                    ) : (
                      <span className="text-xs text-gray-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

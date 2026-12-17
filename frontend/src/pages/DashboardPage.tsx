import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Upload, Users } from "lucide-react";
import { useClasses, useUploads } from "../api/hooks";
import { AddClassModal } from "../components/AddClassModal";
import { CardSkeleton, TableSkeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { formatDateTime } from "../lib/format";

export function DashboardPage() {
  const [addClassOpen, setAddClassOpen] = useState(false);
  const classesQuery = useClasses();
  const uploadsQuery = useUploads();

  const classes = classesQuery.data ?? [];
  const recentUploads = (uploadsQuery.data?.items ?? []).slice(0, 6);

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1F2937]">Classes</h2>
          <button
            type="button"
            onClick={() => setAddClassOpen(true)}
            className="h-8 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>Add class</span>
          </button>
        </div>

        {classesQuery.isLoading ? (
          <CardSkeleton count={3} />
        ) : classesQuery.isError ? (
          <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
            Unable to load classes. Refresh the page to try again.
          </div>
        ) : classes.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600 flex items-center justify-between">
            <span>No classes created yet. Add a class to start uploading student records.</span>
            <button
              type="button"
              onClick={() => setAddClassOpen(true)}
              className="h-8 px-3 bg-[#1F3A5F] text-white text-sm font-medium rounded-[4px] hover:bg-[#162B47]"
            >
              Add class
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {classes.map((cls) => (
              <div
                key={cls.id}
                className="bg-white border border-[#E5E7EB] rounded-[6px] p-4 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#1F2937]">
                      {cls.name} {cls.section}
                    </h3>
                    <span className="text-xs text-gray-500">{cls.academic_year}</span>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-gray-600">
                    <div className="tabular-nums">{cls.student_count} students</div>
                    <div>Last upload: {formatDateTime(cls.last_upload_at)}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-[#E5E7EB]">
                  <Link
                    to={`/uploads/new?classId=${cls.id}`}
                    className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
                  >
                    <Upload size={16} strokeWidth={1.5} />
                    <span>Upload data</span>
                  </Link>
                  <Link
                    to={`/students?classId=${cls.id}`}
                    className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
                  >
                    <Users size={16} strokeWidth={1.5} />
                    <span>Students</span>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1F2937]">Recent uploads</h2>
          <Link
            to="/uploads"
            className="text-xs font-medium text-[#1F3A5F] hover:underline focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
          >
            View all uploads
          </Link>
        </div>

        {uploadsQuery.isLoading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : uploadsQuery.isError ? (
          <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
            Unable to load recent uploads.
          </div>
        ) : recentUploads.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
            No files uploaded yet. Select a class above to upload a CSV or text-based PDF.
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
                  <th className="py-2.5 px-4">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {recentUploads.map((u) => (
                  <tr key={u.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-medium text-[#1F2937]">{u.filename}</td>
                    <td className="px-4 text-gray-600">{u.class_name}</td>
                    <td className="px-4 text-gray-600">{u.period_label || "—"}</td>
                    <td className="px-4">
                      <StatusBadge status={u.status} />
                    </td>
                    <td className="px-4 text-right tabular-nums text-[#1F2937]">
                      {u.commit_result?.rows_written ?? u.counts?.matched_rows ?? 0}
                    </td>
                    <td className="px-4 text-gray-600">{formatDateTime(u.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AddClassModal open={addClassOpen} onClose={() => setAddClassOpen(false)} />
    </div>
  );
}

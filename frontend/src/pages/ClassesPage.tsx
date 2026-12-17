import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Upload, Users } from "lucide-react";
import { useClasses } from "../api/hooks";
import { AddClassModal } from "../components/AddClassModal";
import { TableSkeleton } from "../components/Skeleton";
import { formatDateTime } from "../lib/format";

export function ClassesPage() {
  const [addClassOpen, setAddClassOpen] = useState(false);
  const classesQuery = useClasses();
  const classes = classesQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">
          Manage your classes, student rosters, and data uploads.
        </p>
        <button
          type="button"
          onClick={() => setAddClassOpen(true)}
          className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span>Add class</span>
        </button>
      </div>

      {classesQuery.isLoading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : classesQuery.isError ? (
        <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
          Unable to load classes.
        </div>
      ) : classes.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
          No classes found. Click "Add class" to create one.
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                <th className="py-2.5 px-4">Class</th>
                <th className="py-2.5 px-4">Academic year</th>
                <th className="py-2.5 px-4 text-right">Students</th>
                <th className="py-2.5 px-4">Last upload</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-sm">
              {classes.map((cls) => (
                <tr key={cls.id} className="h-10 hover:bg-[#F7F8FA]">
                  <td className="px-4 font-medium text-[#1F2937]">
                    {cls.name} {cls.section}
                  </td>
                  <td className="px-4 text-gray-600">{cls.academic_year}</td>
                  <td className="px-4 text-right tabular-nums">{cls.student_count}</td>
                  <td className="px-4 text-gray-600">{formatDateTime(cls.last_upload_at)}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <Link
                        to={`/students?classId=${cls.id}`}
                        className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
                      >
                        <Users size={16} strokeWidth={1.5} />
                        <span>Students</span>
                      </Link>
                      <Link
                        to={`/uploads/new?classId=${cls.id}`}
                        className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
                      >
                        <Upload size={16} strokeWidth={1.5} />
                        <span>Upload</span>
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AddClassModal open={addClassOpen} onClose={() => setAddClassOpen(false)} />
    </div>
  );
}

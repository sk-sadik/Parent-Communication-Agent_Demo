import { Fragment, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { useStudentProfile } from "../api/hooks";
import { TableSkeleton } from "../components/Skeleton";
import { formatAttributeValue, formatDateTime } from "../lib/format";

export function StudentProfilePage() {
  const { studentId } = useParams();
  const id = Number(studentId);
  const profileQuery = useStudentProfile(id);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggle = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (profileQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-20 bg-white border border-[#E5E7EB] rounded-[6px] animate-pulse" />
        <TableSkeleton rows={6} cols={5} />
      </div>
    );
  }

  if (profileQuery.isError || !profileQuery.data) {
    return (
      <div className="space-y-3">
        <Link
          to="/students"
          className="inline-flex items-center gap-1.5 text-sm text-[#1F3A5F] hover:underline"
        >
          <ArrowLeft size={16} strokeWidth={1.5} />
          <span>Back to students</span>
        </Link>
        <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
          Student profile could not be loaded.
        </div>
      </div>
    );
  }

  const profile = profileQuery.data;

  return (
    <div className="space-y-4">
      <Link
        to={`/students?classId=${profile.class_id}`}
        className="inline-flex items-center gap-1.5 text-sm text-[#1F3A5F] hover:underline focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
      >
        <ArrowLeft size={16} strokeWidth={1.5} />
        <span>Back to students</span>
      </Link>

      <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-gray-500 tabular-nums">
            {profile.student_code}
          </div>
          <h2 className="text-lg font-semibold text-[#1F2937] mt-0.5">{profile.full_name}</h2>
        </div>
        <div className="text-sm text-gray-600 flex flex-wrap items-center gap-4">
          <span>Class: {profile.class_name}</span>
          <span>Academic year: {profile.academic_year}</span>
          {profile.telegram_id && (
            <span>
              Telegram ID:{" "}
              <code className="font-mono text-xs text-[#1F2937] bg-[#F7F8FA] border border-[#E5E7EB] px-2 py-0.5 rounded-[4px]">
                {profile.telegram_id}
              </code>
            </span>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
              <th className="py-2.5 px-4">Parameter</th>
              <th className="py-2.5 px-4">Latest value</th>
              <th className="py-2.5 px-4">Period</th>
              <th className="py-2.5 px-4">Source file</th>
              <th className="py-2.5 px-4">Updated</th>
              <th className="py-2.5 px-4 text-right">History</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB] text-sm">
            {profile.parameters.map((param) => {
              const isOpen = !!expanded[param.key];
              const hasHistory = param.history.length > 0;
              return (
                <Fragment key={param.key}>
                  <tr className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-medium text-[#1F2937]">
                      <span>{param.label}</span>
                      <span className="ml-2 text-xs text-gray-400">{param.data_type}</span>
                    </td>
                    <td className="px-4 tabular-nums font-medium text-[#1F2937]">
                      {param.latest
                        ? formatAttributeValue(
                            param.latest.value_text,
                            param.latest.value_number,
                            param.latest.value_date,
                            param.data_type
                          )
                        : "—"}
                    </td>
                    <td className="px-4 text-gray-600">{param.latest?.period_label || "—"}</td>
                    <td className="px-4 text-gray-600">{param.latest?.source_filename || "—"}</td>
                    <td className="px-4 text-gray-600">
                      {param.latest ? formatDateTime(param.latest.created_at) : "—"}
                    </td>
                    <td className="px-4 text-right">
                      {hasHistory ? (
                        <button
                          type="button"
                          onClick={() => toggle(param.key)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1F3A5F] hover:underline focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
                        >
                          {isOpen ? (
                            <ChevronDown size={16} strokeWidth={1.5} />
                          ) : (
                            <ChevronRight size={16} strokeWidth={1.5} />
                          )}
                          <span className="tabular-nums">{param.history.length} entries</span>
                        </button>
                      ) : (
                        <span className="text-xs text-gray-400">None</span>
                      )}
                    </td>
                  </tr>
                  {isOpen &&
                    param.history.map((entry) => (
                      <tr key={entry.id} className="bg-[#F7F8FA]/70 text-xs text-gray-600 h-9">
                        <td className="pl-10 pr-4">Entry #{entry.id}</td>
                        <td className="px-4 tabular-nums font-medium text-[#1F2937]">
                          {formatAttributeValue(
                            entry.value_text,
                            entry.value_number,
                            entry.value_date,
                            param.data_type
                          )}
                        </td>
                        <td className="px-4">{entry.period_label || "—"}</td>
                        <td className="px-4">{entry.source_filename}</td>
                        <td className="px-4">{formatDateTime(entry.created_at)}</td>
                        <td className="px-4" />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

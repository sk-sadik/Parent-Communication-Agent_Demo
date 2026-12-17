import { FormEvent, useState } from "react";
import { Plus, Search, ShieldCheck, X } from "lucide-react";
import { ApiError } from "../api/client";
import {
  useCreateInstituteTeacher,
  useInstituteAuditLogs,
  useInstituteClasses,
  useInstituteOverview,
  useInstituteStudents,
  useInstituteTeachers,
  useSetSupportAccess,
} from "../api/hooks";
import { CardSkeleton, TableSkeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { formatDateTime } from "../lib/format";

export function InstituteAdminPage({
  tab = "overview",
}: {
  tab?: "overview" | "teachers" | "classes" | "students" | "audit";
}) {
  const overviewQuery = useInstituteOverview();
  const teachersQuery = useInstituteTeachers();
  const classesQuery = useInstituteClasses();
  const auditQuery = useInstituteAuditLogs();
  const createTeacher = useCreateInstituteTeacher();
  const setSupportAccess = useSetSupportAccess();

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const studentsQuery = useInstituteStudents(search, page);

  const [addOpen, setAddOpen] = useState(false);
  const [tName, setTName] = useState("");
  const [tEmail, setTEmail] = useState("");
  const [tPassword, setTPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const handleAddTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!tName.trim() || !tEmail.trim() || tPassword.length < 6) {
      setFormError("Enter name, valid email, and password (min 6 characters).");
      return;
    }
    setFormError(null);
    try {
      await createTeacher.mutateAsync({
        name: tName.trim(),
        email: tEmail.trim(),
        password: tPassword,
      });
      setAddOpen(false);
      setTName("");
      setTEmail("");
      setTPassword("");
    } catch (err) {
      setFormError(err instanceof ApiError ? err.detail : "Could not add teacher.");
    }
  };

  if (tab === "teachers") {
    const teachers = teachersQuery.data?.items ?? [];
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-600">
            Manage teachers within your institute. Each new teacher receives the 4 core student attributes.
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>Add teacher</span>
          </button>
        </div>

        {teachersQuery.isLoading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : teachers.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
            No teachers in this institute yet.
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">Email</th>
                  <th className="py-2.5 px-4 text-right">Classes</th>
                  <th className="py-2.5 px-4 text-right">Students</th>
                  <th className="py-2.5 px-4">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {teachers.map((t) => (
                  <tr key={t.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-medium text-[#1F2937]">{t.name}</td>
                    <td className="px-4 text-gray-600">{t.email}</td>
                    <td className="px-4 text-right tabular-nums">{t.class_count}</td>
                    <td className="px-4 text-right tabular-nums">{t.student_count}</td>
                    <td className="px-4 text-gray-600">{formatDateTime(t.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {addOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] shadow-lg w-full max-w-md">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
                <h2 className="text-base font-semibold text-[#1F2937]">Add teacher</h2>
                <button type="button" onClick={() => setAddOpen(false)} className="p-1 text-gray-500">
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
              <form onSubmit={handleAddTeacher} className="p-4 space-y-3">
                {formError && (
                  <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-[4px] px-3 py-2">
                    {formError}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Full name</label>
                  <input
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Email</label>
                  <input
                    type="email"
                    value={tEmail}
                    onChange={(e) => setTEmail(e.target.value)}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Password</label>
                  <input
                    type="password"
                    value={tPassword}
                    onChange={(e) => setTPassword(e.target.value)}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                  <button
                    type="button"
                    onClick={() => setAddOpen(false)}
                    className="h-9 px-3 text-sm border border-[#E5E7EB] rounded-[4px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createTeacher.isPending}
                    className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px]"
                  >
                    {createTeacher.isPending ? "Adding..." : "Add teacher"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === "classes") {
    const classes = classesQuery.data?.items ?? [];
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Classes across all teachers in your institute.</p>
        {classesQuery.isLoading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Academic year</th>
                  <th className="py-2.5 px-4">Teacher</th>
                  <th className="py-2.5 px-4 text-right">Students</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {classes.map((c) => (
                  <tr key={c.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-medium">{c.name} {c.section}</td>
                    <td className="px-4 text-gray-600">{c.academic_year}</td>
                    <td className="px-4 text-gray-600">{c.teacher_name} ({c.teacher_email})</td>
                    <td className="px-4 text-right tabular-nums">{c.student_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (tab === "students") {
    const data = studentsQuery.data;
    const students = data?.items ?? [];
    return (
      <div className="space-y-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-3 flex items-center justify-between">
          <div className="relative">
            <Search
              size={16}
              strokeWidth={1.5}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search code, name, or Telegram ID"
              className="h-9 pl-8 pr-3 w-64 border border-[#E5E7EB] rounded-[4px] text-sm"
            />
          </div>
          <div className="text-xs text-gray-600 tabular-nums">
            {data?.total ?? 0} students in own institute
          </div>
        </div>

        {studentsQuery.isLoading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">Telegram ID</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Teacher</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {students.map((s) => (
                  <tr key={s.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-medium text-[#1F3A5F] tabular-nums">{s.student_code}</td>
                    <td className="px-4 font-medium">{s.full_name}</td>
                    <td className="px-4 font-mono text-xs">{s.telegram_id || "—"}</td>
                    <td className="px-4 text-gray-600">{s.class_name}</td>
                    <td className="px-4 text-gray-600">{s.teacher_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (tab === "audit") {
    const logs = auditQuery.data?.items ?? [];
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">Audit logs scoped to your institute.</p>
        {auditQuery.isLoading ? (
          <TableSkeleton rows={5} cols={4} />
        ) : logs.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
            No audit events recorded for this institute yet.
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {logs.map((l) => (
                  <tr key={l.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 text-gray-600">{formatDateTime(l.created_at)}</td>
                    <td className="px-4 font-medium">{l.actor_email}</td>
                    <td className="px-4 font-mono text-xs">{l.action}</td>
                    <td className="px-4 text-xs text-gray-600">{JSON.stringify(l.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  const ov = overviewQuery.data;

  return (
    <div className="space-y-6">
      {overviewQuery.isLoading ? (
        <CardSkeleton count={3} />
      ) : ov ? (
        <>
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-mono text-[#1F3A5F]">{ov.institute.code}</div>
              <h2 className="text-lg font-semibold text-[#1F2937]">{ov.institute.name}</h2>
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge
                status={ov.institute.status === "active" ? "committed" : "failed"}
                label={ov.institute.status === "active" ? "Active" : "Suspended"}
              />
              <span className="text-xs px-2.5 py-1 bg-[#F7F8FA] border border-[#E5E7EB] rounded capitalize">
                {ov.institute.plan} plan
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
              <div className="text-xs text-gray-500">Teachers</div>
              <div className="text-2xl font-semibold mt-1 tabular-nums">
                {ov.counts.teachers} / {ov.institute.max_teachers}
              </div>
            </div>
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
              <div className="text-xs text-gray-500">Classes</div>
              <div className="text-2xl font-semibold mt-1 tabular-nums">{ov.counts.classes}</div>
            </div>
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
              <div className="text-xs text-gray-500">Students</div>
              <div className="text-2xl font-semibold mt-1 tabular-nums">
                {ov.counts.students} / {ov.institute.max_students}
              </div>
            </div>
            <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
              <div className="text-xs text-gray-500">Uploads</div>
              <div className="text-2xl font-semibold mt-1 tabular-nums">{ov.counts.uploads}</div>
            </div>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2937]">
                <ShieldCheck size={16} strokeWidth={1.5} className="text-[#1F3A5F]" />
                <span>Super Admin support access</span>
              </div>
              <p className="text-xs text-gray-600">
                {ov.institute.support_access_enabled
                  ? `Permitted until ${formatDateTime(ov.institute.support_access_expires_at)}`
                  : "Currently blocked. Grant temporary permission only when requesting platform support."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {ov.institute.support_access_enabled ? (
                <button
                  type="button"
                  onClick={() => void setSupportAccess.mutateAsync({ enabled: false })}
                  className="h-9 px-3 text-sm font-medium text-red-700 bg-white border border-red-200 rounded-[4px] hover:bg-red-50"
                >
                  Revoke access
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void setSupportAccess.mutateAsync({ enabled: true, duration_minutes: 60 })
                  }
                  className="h-9 px-3 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
                >
                  Grant 60-min access
                </button>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

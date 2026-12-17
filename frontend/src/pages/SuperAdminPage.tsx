import { FormEvent, useState } from "react";
import { Plus, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { ApiError, InstituteItem, apiFetch } from "../api/client";
import {
  useCreateInstitute,
  useSuperAdminAuditLogs,
  useSuperAdminInstitutes,
  useSuperAdminOverview,
  useUpdateInstitute,
} from "../api/hooks";
import { CardSkeleton, TableSkeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { formatDateTime } from "../lib/format";

export function SuperAdminPage({ tab = "overview" }: { tab?: "overview" | "audit" }) {
  const overviewQuery = useSuperAdminOverview();
  const institutesQuery = useSuperAdminInstitutes();
  const auditQuery = useSuperAdminAuditLogs();
  const createInstitute = useCreateInstitute();
  const updateInstitute = useUpdateInstitute();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [plan, setPlan] = useState<"free" | "standard" | "enterprise">("standard");
  const [maxTeachers, setMaxTeachers] = useState(50);
  const [maxStudents, setMaxStudents] = useState(1000);
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [supportMessage, setSupportMessage] = useState<string | null>(null);
  const [supportError, setSupportError] = useState<string | null>(null);
  const [editingInst, setEditingInst] = useState<InstituteItem | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim() || !adminName.trim() || !adminEmail.trim() || adminPassword.length < 6) {
      setFormError("Complete all required fields (password min 6 characters).");
      return;
    }
    setFormError(null);
    try {
      await createInstitute.mutateAsync({
        name: name.trim(),
        code: code.trim(),
        plan,
        max_teachers: Number(maxTeachers) || 50,
        max_students: Number(maxStudents) || 1000,
        admin_name: adminName.trim(),
        admin_email: adminEmail.trim(),
        admin_password: adminPassword,
      });
      setCreateOpen(false);
      setName("");
      setCode("");
      setAdminName("");
      setAdminEmail("");
      setAdminPassword("");
    } catch (err) {
      setFormError(err instanceof ApiError ? err.detail : "Could not create institute.");
    }
  };

  const handleToggleStatus = async (inst: InstituteItem) => {
    const nextStatus = inst.status === "active" ? "suspended" : "active";
    await updateInstitute.mutateAsync({ id: inst.id, status: nextStatus });
  };

  const handleSupportView = async (inst: InstituteItem) => {
    setSupportError(null);
    setSupportMessage(null);
    try {
      const data = await apiFetch<{
        institute: { code: string; name: string };
        staff: Array<{ name: string; email: string; role: string; class_count: number }>;
        expires_at: string;
      }>(`/api/super-admin/institutes/${inst.id}/support-view`);
      setSupportMessage(
        `Support view for ${data.institute.name} (${data.institute.code}): ${data.staff.length} staff accounts. ` +
          `Access expires ${formatDateTime(data.expires_at)}. Event logged.`
      );
    } catch (err) {
      setSupportError(err instanceof ApiError ? err.detail : "Support access denied.");
    }
  };

  if (tab === "audit") {
    const logs = auditQuery.data?.items ?? [];
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          Platform-wide administrative and support-access audit trail.
        </p>
        {auditQuery.isLoading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : logs.length === 0 ? (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
            No audit events recorded yet.
          </div>
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {logs.map((l) => (
                  <tr key={l.id} className="h-10 hover:bg-[#F7F8FA]">
                    <td className="px-4 text-gray-600 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                    <td className="px-4 font-medium">{l.actor_email}</td>
                    <td className="px-4 text-gray-600">{l.actor_role}</td>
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
  const institutes = institutesQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      {overviewQuery.isLoading ? (
        <CardSkeleton count={4} />
      ) : ov ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
            <div className="text-xs text-gray-500">Institutes (tenants)</div>
            <div className="text-2xl font-semibold text-[#1F2937] mt-1 tabular-nums">
              {ov.total_institutes}
            </div>
            <div className="text-xs text-gray-600 mt-1 tabular-nums">
              {ov.active_institutes} active · {ov.suspended_institutes} suspended
            </div>
          </div>
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
            <div className="text-xs text-gray-500">Total teachers</div>
            <div className="text-2xl font-semibold text-[#1F2937] mt-1 tabular-nums">
              {ov.total_teachers}
            </div>
            <div className="text-xs text-gray-600 mt-1">Across all active tenants</div>
          </div>
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
            <div className="text-xs text-gray-500">Total students (aggregate)</div>
            <div className="text-2xl font-semibold text-[#1F2937] mt-1 tabular-nums">
              {ov.total_students}
            </div>
            <div className="text-xs text-gray-600 mt-1">No routine PII access</div>
          </div>
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-4">
            <div className="text-xs text-gray-500">Providers</div>
            <div className="mt-2 space-y-1 text-xs text-gray-700">
              <div>Gemini AI: {ov.platform_config.gemini_configured ? "Configured" : "Not set"}</div>
              <div>Telegram Bot: {ov.platform_config.telegram_configured ? "Configured" : "Not set"}</div>
              <div>FCM Push: {ov.platform_config.fcm_configured ? "Configured" : "Not configured"}</div>
            </div>
          </div>
        </div>
      ) : null}

      {supportError && (
        <div className="bg-red-50 border border-red-200 rounded-[6px] px-4 py-3 text-sm text-red-700 flex items-center gap-2">
          <ShieldAlert size={16} strokeWidth={1.5} />
          <span>{supportError}</span>
        </div>
      )}
      {supportMessage && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-[6px] px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <ShieldCheck size={16} strokeWidth={1.5} />
          <span>{supportMessage}</span>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1F2937]">Institutes</h2>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47]"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>Create institute</span>
          </button>
        </div>

        {institutesQuery.isLoading ? (
          <TableSkeleton rows={3} cols={6} />
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-gray-600">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Institute</th>
                  <th className="py-2.5 px-4">Plan</th>
                  <th className="py-2.5 px-4 text-right">Teachers</th>
                  <th className="py-2.5 px-4 text-right">Students</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Support access</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {institutes.map((inst) => (
                  <tr key={inst.id} className="h-11 hover:bg-[#F7F8FA]">
                    <td className="px-4 font-mono text-xs font-semibold text-[#1F3A5F]">
                      {inst.code}
                    </td>
                    <td className="px-4 font-medium text-[#1F2937]">{inst.name}</td>
                    <td className="px-4 capitalize text-gray-600">{inst.plan}</td>
                    <td className="px-4 text-right tabular-nums">
                      {inst.teacher_count} / {inst.max_teachers}
                    </td>
                    <td className="px-4 text-right tabular-nums">
                      {inst.student_count} / {inst.max_students}
                    </td>
                    <td className="px-4">
                      <StatusBadge
                        status={inst.status === "active" ? "committed" : "failed"}
                        label={inst.status === "active" ? "Active" : "Suspended"}
                      />
                    </td>
                    <td className="px-4 text-xs text-gray-600">
                      {inst.support_access_enabled ? "Permitted" : "Blocked"}
                    </td>
                    <td className="px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSupportView(inst)}
                          className="h-7 px-2.5 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
                        >
                          Support view
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingInst(inst)}
                          className="h-7 px-2.5 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
                        >
                          Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(inst)}
                          className="h-7 px-2.5 text-xs font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50"
                        >
                          {inst.status === "active" ? "Suspend" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create Institute Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="bg-white border border-[#E5E7EB] rounded-[6px] shadow-lg w-full max-w-lg">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
              <h2 className="text-base font-semibold text-[#1F2937]">Create institute</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-gray-500 hover:text-[#1F2937]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-4 space-y-3">
              {formError && (
                <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-[4px] px-3 py-2">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Institute name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Green Valley High"
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Code</label>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="INST-C"
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Plan</label>
                  <select
                    value={plan}
                    onChange={(e) => setPlan(e.target.value as "free" | "standard" | "enterprise")}
                    className="w-full h-9 px-2 border border-[#E5E7EB] rounded-[4px] text-sm"
                  >
                    <option value="free">Free</option>
                    <option value="standard">Standard</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Max teachers</label>
                  <input
                    type="number"
                    value={maxTeachers}
                    onChange={(e) => setMaxTeachers(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Max students</label>
                  <input
                    type="number"
                    value={maxStudents}
                    onChange={(e) => setMaxStudents(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-[#E5E7EB] grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Admin name</label>
                  <input
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    placeholder="Principal Name"
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Admin email</label>
                  <input
                    type="email"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="admin@school.edu"
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Admin password</label>
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-9 px-3 text-sm border border-[#E5E7EB] rounded-[4px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createInstitute.isPending}
                  className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px]"
                >
                  {createInstitute.isPending ? "Creating..." : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Plan Modal */}
      {editingInst && (
        <PlanModal
          inst={editingInst}
          onClose={() => setEditingInst(null)}
          onSave={async (vals) => {
            await updateInstitute.mutateAsync({ id: editingInst.id, ...vals });
            setEditingInst(null);
          }}
        />
      )}
    </div>
  );
}

function PlanModal({
  inst,
  onClose,
  onSave,
}: {
  inst: InstituteItem;
  onClose: () => void;
  onSave: (vals: {
    plan: "free" | "standard" | "enterprise";
    max_teachers: number;
    max_students: number;
  }) => Promise<void>;
}) {
  const [plan, setPlan] = useState(inst.plan);
  const [maxTeachers, setMaxTeachers] = useState(inst.max_teachers);
  const [maxStudents, setMaxStudents] = useState(inst.max_students);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="bg-white border border-[#E5E7EB] rounded-[6px] shadow-lg w-full max-w-sm">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
          <h2 className="text-base font-semibold text-[#1F2937]">
            Plan limits · {inst.code}
          </h2>
          <button type="button" onClick={onClose} className="p-1 text-gray-500">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave({ plan, max_teachers: maxTeachers, max_students: maxStudents });
          }}
          className="p-4 space-y-3"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Subscription plan</label>
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value as "free" | "standard" | "enterprise")}
              className="w-full h-9 px-2 border border-[#E5E7EB] rounded-[4px] text-sm"
            >
              <option value="free">Free</option>
              <option value="standard">Standard</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Max teachers</label>
            <input
              type="number"
              value={maxTeachers}
              onChange={(e) => setMaxTeachers(Number(e.target.value))}
              className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Max students</label>
            <input
              type="number"
              value={maxStudents}
              onChange={(e) => setMaxStudents(Number(e.target.value))}
              className="w-full h-9 px-3 border border-[#E5E7EB] rounded-[4px] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button type="button" onClick={onClose} className="h-9 px-3 text-sm border border-[#E5E7EB] rounded-[4px]">
              Cancel
            </button>
            <button type="submit" className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px]">
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

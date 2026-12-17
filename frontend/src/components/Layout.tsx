import { ReactNode, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BookOpen,
  Building2,
  ChevronDown,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Teacher } from "../api/client";
import { useLogout } from "../api/hooks";

const TEACHER_NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/classes", label: "Classes", icon: BookOpen, end: false },
  { to: "/students", label: "Students", icon: Users, end: false },
  { to: "/uploads", label: "Uploads", icon: FileSpreadsheet, end: false },
  { to: "/assistant", label: "Assistant", icon: MessageSquare, end: false },
];

const SUPER_ADMIN_NAV = [
  { to: "/super-admin", label: "Platform", icon: Building2, end: true },
  { to: "/super-admin/audit", label: "Audit Logs", icon: ShieldCheck, end: false },
];

const INSTITUTE_ADMIN_NAV = [
  { to: "/institute-admin", label: "Institute", icon: LayoutDashboard, end: true },
  { to: "/institute-admin/teachers", label: "Teachers", icon: Users, end: false },
  { to: "/institute-admin/classes", label: "Classes", icon: BookOpen, end: false },
  { to: "/institute-admin/students", label: "Students", icon: GraduationCap, end: false },
  { to: "/institute-admin/audit", label: "Audit Logs", icon: ShieldCheck, end: false },
];

const ROLE_LABELS: Record<Teacher["role"], string> = {
  super_admin: "Super Admin",
  institute_admin: "Institute Admin",
  teacher: "Teacher",
};

export function Layout({
  title,
  teacher,
  actions,
  children,
}: {
  title: string;
  teacher: Teacher;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const logout = useLogout();
  const navigate = useNavigate();

  const navItems =
    teacher.role === "super_admin"
      ? SUPER_ADMIN_NAV
      : teacher.role === "institute_admin"
      ? INSTITUTE_ADMIN_NAV
      : TEACHER_NAV;

  const handleLogout = async () => {
    await logout.mutateAsync();
    navigate("/login");
  };

  return (
    <div className="min-h-screen flex bg-[#F7F8FA] text-[#1F2937]">
      <aside className="w-56 shrink-0 bg-white border-r border-[#E5E7EB] flex flex-col fixed inset-y-0 left-0 z-30">
        <div className="h-14 px-4 flex items-center border-b border-[#E5E7EB]">
          <span className="font-semibold text-[15px] tracking-tight text-[#1F3A5F]">
            Student Records
          </span>
        </div>

        <nav className="flex-1 p-2 space-y-1" aria-label="Primary navigation">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-[4px] text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#1F3A5F] ${
                  isActive
                    ? "bg-[#1F3A5F] text-white"
                    : "text-[#1F2937] hover:bg-[#F7F8FA]"
                }`
              }
            >
              <Icon size={16} strokeWidth={1.5} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-[#E5E7EB] text-xs text-gray-500 space-y-0.5">
          <div className="font-medium text-[#1F2937]">{ROLE_LABELS[teacher.role]}</div>
          {teacher.institute_name && <div className="truncate">{teacher.institute_name}</div>}
        </div>
      </aside>

      <div className="flex-1 pl-56 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-[#E5E7EB] px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-4 min-w-0">
            <h1 className="text-base font-semibold text-[#1F2937] truncate">{title}</h1>
          </div>

          <div className="flex items-center gap-3">
            {actions}

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="h-9 px-3 flex items-center gap-2 text-sm text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
                aria-expanded={menuOpen}
              >
                <span className="font-medium">{teacher.name}</span>
                <ChevronDown size={16} strokeWidth={1.5} className="text-gray-500" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1 w-56 bg-white border border-[#E5E7EB] rounded-[6px] shadow-md py-1 z-40">
                  <div className="px-3 py-2 border-b border-[#E5E7EB]">
                    <div className="text-sm font-medium text-[#1F2937] truncate">{teacher.name}</div>
                    <div className="text-xs text-gray-500 truncate">{teacher.email}</div>
                    <div className="text-[11px] text-[#1F3A5F] mt-0.5">{ROLE_LABELS[teacher.role]}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full px-3 py-2 text-left text-sm text-[#1F2937] hover:bg-[#F7F8FA] flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
                  >
                    <LogOut size={16} strokeWidth={1.5} />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-6">
          <div className="max-w-[1280px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );
}

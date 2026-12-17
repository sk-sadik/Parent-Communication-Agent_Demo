import { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Teacher } from "./api/client";
import { useMe } from "./api/hooks";
import { Layout } from "./components/Layout";
import { AssistantPage } from "./pages/AssistantPage";
import { ClassesPage } from "./pages/ClassesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InstituteAdminPage } from "./pages/InstituteAdminPage";
import { LoginPage } from "./pages/LoginPage";
import { StudentProfilePage } from "./pages/StudentProfilePage";
import { StudentsPage } from "./pages/StudentsPage";
import { SuperAdminPage } from "./pages/SuperAdminPage";
import { UploadWizardPage } from "./pages/UploadWizardPage";
import { UploadsHistoryPage } from "./pages/UploadsHistoryPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
    },
  },
});

function homeForRole(role: Teacher["role"]): string {
  if (role === "super_admin") return "/super-admin";
  if (role === "institute_admin") return "/institute-admin";
  return "/";
}

function ProtectedShell({
  title,
  allowedRoles,
  children,
}: {
  title: string;
  allowedRoles?: Array<Teacher["role"]>;
  children: ReactNode;
}) {
  const { data: teacher, isLoading } = useMe();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center text-sm text-gray-600">
        Loading workspace...
      </div>
    );
  }

  if (!teacher) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(teacher.role)) {
    return <Navigate to={homeForRole(teacher.role)} replace />;
  }

  return (
    <Layout title={title} teacher={teacher}>
      {children}
    </Layout>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Level 1: Super Admin */}
          <Route
            path="/super-admin"
            element={
              <ProtectedShell title="Platform Overview" allowedRoles={["super_admin"]}>
                <SuperAdminPage tab="overview" />
              </ProtectedShell>
            }
          />
          <Route
            path="/super-admin/audit"
            element={
              <ProtectedShell title="Platform Audit Logs" allowedRoles={["super_admin"]}>
                <SuperAdminPage tab="audit" />
              </ProtectedShell>
            }
          />

          {/* Level 2: Institute Admin */}
          <Route
            path="/institute-admin"
            element={
              <ProtectedShell title="Institute Overview" allowedRoles={["institute_admin"]}>
                <InstituteAdminPage tab="overview" />
              </ProtectedShell>
            }
          />
          <Route
            path="/institute-admin/teachers"
            element={
              <ProtectedShell title="Institute Teachers" allowedRoles={["institute_admin"]}>
                <InstituteAdminPage tab="teachers" />
              </ProtectedShell>
            }
          />
          <Route
            path="/institute-admin/classes"
            element={
              <ProtectedShell title="Institute Classes" allowedRoles={["institute_admin"]}>
                <InstituteAdminPage tab="classes" />
              </ProtectedShell>
            }
          />
          <Route
            path="/institute-admin/students"
            element={
              <ProtectedShell title="Institute Students" allowedRoles={["institute_admin"]}>
                <InstituteAdminPage tab="students" />
              </ProtectedShell>
            }
          />
          <Route
            path="/institute-admin/audit"
            element={
              <ProtectedShell title="Institute Audit Logs" allowedRoles={["institute_admin"]}>
                <InstituteAdminPage tab="audit" />
              </ProtectedShell>
            }
          />

          {/* Level 3: Teacher */}
          <Route
            path="/"
            element={
              <ProtectedShell title="Dashboard" allowedRoles={["teacher"]}>
                <DashboardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/classes"
            element={
              <ProtectedShell title="Classes" allowedRoles={["teacher"]}>
                <ClassesPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/students"
            element={
              <ProtectedShell title="Students" allowedRoles={["teacher"]}>
                <StudentsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/students/:studentId"
            element={
              <ProtectedShell title="Student Profile" allowedRoles={["teacher"]}>
                <StudentProfilePage />
              </ProtectedShell>
            }
          />
          <Route
            path="/uploads"
            element={
              <ProtectedShell title="Uploads" allowedRoles={["teacher"]}>
                <UploadsHistoryPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/uploads/new"
            element={
              <ProtectedShell title="Upload Data" allowedRoles={["teacher"]}>
                <UploadWizardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/assistant"
            element={
              <ProtectedShell title="Assistant" allowedRoles={["teacher"]}>
                <AssistantPage />
              </ProtectedShell>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;

import { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMe } from "./api/hooks";
import { Layout } from "./components/Layout";
import { AssistantPage } from "./pages/AssistantPage";
import { ClassesPage } from "./pages/ClassesPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { StudentProfilePage } from "./pages/StudentProfilePage";
import { StudentsPage } from "./pages/StudentsPage";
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

function ProtectedShell({ title, children }: { title: string; children: ReactNode }) {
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
          <Route
            path="/"
            element={
              <ProtectedShell title="Dashboard">
                <DashboardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/classes"
            element={
              <ProtectedShell title="Classes">
                <ClassesPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/students"
            element={
              <ProtectedShell title="Students">
                <StudentsPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/students/:studentId"
            element={
              <ProtectedShell title="Student Profile">
                <StudentProfilePage />
              </ProtectedShell>
            }
          />
          <Route
            path="/uploads"
            element={
              <ProtectedShell title="Uploads">
                <UploadsHistoryPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/uploads/new"
            element={
              <ProtectedShell title="Upload Data">
                <UploadWizardPage />
              </ProtectedShell>
            }
          />
          <Route
            path="/assistant"
            element={
              <ProtectedShell title="Assistant">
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

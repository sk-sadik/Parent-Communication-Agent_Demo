import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { api } from "../lib/api";

interface Teacher {
  teacherId: string;
  instituteId: string;
  email: string;
  name: string;
  assignedClass?: string;
}

interface AuthContextType {
  teacher: Teacher | null;
  token: string | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("teacher_token"));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      const storedToken = localStorage.getItem("teacher_token");
      if (storedToken) {
        try {
          api.defaults.headers.common["Authorization"] = `Bearer ${storedToken}`;
          const response = await api.get("/api/teacher/me");
          if (response.data.ok) {
            setTeacher(response.data.teacher);
            setToken(storedToken);
          } else {
            localStorage.removeItem("teacher_token");
            delete api.defaults.headers.common["Authorization"];
          }
        } catch {
          localStorage.removeItem("teacher_token");
          delete api.defaults.headers.common["Authorization"];
        }
      }
      setLoading(false);
    };
    initAuth();
  }, []);

  const login = async (email: string, password: string) => {
    try {
      const response = await api.post("/api/teacher/login", { email, password });
      if (response.data.ok) {
        const { token: newToken, teacher: teacherData } = response.data;
        localStorage.setItem("teacher_token", newToken);
        api.defaults.headers.common["Authorization"] = `Bearer ${newToken}`;
        setToken(newToken);
        setTeacher(teacherData);
        return { success: true };
      }
      return { success: false, error: response.data.message || "Login failed" };
    } catch (error: any) {
      return { success: false, error: error.response?.data?.message || "Login failed" };
    }
  };

  const logout = () => {
    localStorage.removeItem("teacher_token");
    delete api.defaults.headers.common["Authorization"];
    setToken(null);
    setTeacher(null);
  };

  return (
    <AuthContext.Provider value={{ teacher, token, isAuthenticated: !!teacher, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
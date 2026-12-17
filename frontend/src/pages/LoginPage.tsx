import { FormEvent, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useLogin, useMe } from "../api/hooks";

function homeForRole(role: string): string {
  if (role === "super_admin") return "/super-admin";
  if (role === "institute_admin") return "/institute-admin";
  return "/";
}

export function LoginPage() {
  const { data: me, isLoading: meLoading } = useMe();
  const login = useLogin();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);

  if (!meLoading && me) {
    return <Navigate to={homeForRole(me.role)} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: { email?: string; password?: string } = {};
    if (!email.trim() || !email.includes("@")) {
      errs.email = "Enter a valid email address.";
    }
    if (!password) {
      errs.password = "Enter your password.";
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setServerError(null);
    try {
      const user = await login.mutateAsync({ email: email.trim(), password });
      navigate(homeForRole(user.role), { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.detail : "Sign in failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-[#E5E7EB] rounded-[6px] p-6">
        <div className="mb-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#1F3A5F]">
            Student Records Portal
          </div>
          <h1 className="mt-1 text-lg font-semibold text-[#1F2937]">Sign in</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-[4px] px-3 py-2"
            >
              {serverError}
            </div>
          )}

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-[#1F2937] mb-1">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-[#1F2937] mb-1">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            />
            {fieldErrors.password && (
              <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={login.isPending}
            className="w-full h-9 bg-[#1F3A5F] text-white text-sm font-medium rounded-[4px] hover:bg-[#162B47] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
          >
            {login.isPending ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

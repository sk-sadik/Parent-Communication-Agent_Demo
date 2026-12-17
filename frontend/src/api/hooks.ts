import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  apiFetch,
  AssistantChatResponse,
  AssistantStatusResponse,
  AttributeItem,
  ClassItem,
  FaqListResponse,
  StudentProfile,
  StudentsPageResponse,
  Teacher,
  UploadCommitResult,
  UploadListItem,
  UploadPreview,
} from "./client";

export function useMe() {
  return useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<Teacher>("/api/auth/me"),
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { email: string; password: string }) =>
      apiFetch<Teacher>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (teacher) => {
      qc.setQueryData(["auth", "me"], teacher);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
    onSuccess: () => {
      qc.clear();
    },
  });
}

export function useClasses(enabled = true) {
  return useQuery({
    queryKey: ["classes"],
    queryFn: () => apiFetch<ClassItem[]>("/api/classes"),
    enabled,
  });
}

export function useCreateClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; section: string; academic_year: string }) =>
      apiFetch<ClassItem>("/api/classes", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["classes"] });
    },
  });
}

export function useAttributes(enabled = true) {
  return useQuery({
    queryKey: ["attributes"],
    queryFn: () => apiFetch<{ items: AttributeItem[] }>("/api/attributes"),
    enabled,
  });
}

export function useStudents(params: {
  classId?: number;
  search?: string;
  period?: string;
  page?: number;
  pageSize?: number;
}) {
  const searchParams = new URLSearchParams();
  if (params.classId) searchParams.set("class_id", String(params.classId));
  if (params.search && params.search.trim()) searchParams.set("search", params.search.trim());
  if (params.period && params.period.trim()) searchParams.set("period", params.period.trim());
  searchParams.set("page", String(params.page ?? 1));
  searchParams.set("page_size", String(params.pageSize ?? 25));

  return useQuery({
    queryKey: ["students", params],
    queryFn: () => apiFetch<StudentsPageResponse>(`/api/students?${searchParams.toString()}`),
  });
}

export function useStudentProfile(studentId: number) {
  return useQuery({
    queryKey: ["student", studentId],
    queryFn: () => apiFetch<StudentProfile>(`/api/students/${studentId}`),
    enabled: Number.isFinite(studentId) && studentId > 0,
  });
}

export function useUploads(classId?: number) {
  const qs = classId ? `?class_id=${classId}` : "";
  return useQuery({
    queryKey: ["uploads", classId ?? "all"],
    queryFn: () => apiFetch<{ items: UploadListItem[] }>(`/api/uploads${qs}`),
  });
}

export function useCreateUploadPreview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (formData: FormData) =>
      apiFetch<UploadPreview>("/api/uploads", {
        method: "POST",
        body: formData,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["uploads"] });
    },
  });
}

export function useCommitUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      uploadId: number;
      mapping_overrides: Record<string, string>;
      ignored_columns: string[];
      create_unmatched_rows: Array<{ row_number: number; student_code?: string; full_name?: string }>;
    }) =>
      apiFetch<UploadCommitResult>(`/api/uploads/${args.uploadId}/commit`, {
        method: "POST",
        body: JSON.stringify({
          mapping_overrides: args.mapping_overrides,
          ignored_columns: args.ignored_columns,
          create_unmatched_rows: args.create_unmatched_rows,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["uploads"] });
      qc.invalidateQueries({ queryKey: ["classes"] });
      qc.invalidateQueries({ queryKey: ["students"] });
      qc.invalidateQueries({ queryKey: ["attributes"] });
      qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });
}

export function useUndoUpload() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (uploadId: number) =>
      apiFetch<{
        upload_id: number;
        status: string;
        values_deleted: number;
        attributes_deleted: number;
        students_deleted: number;
      }>(`/api/uploads/${uploadId}/undo`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["uploads"] });
      qc.invalidateQueries({ queryKey: ["classes"] });
      qc.invalidateQueries({ queryKey: ["students"] });
      qc.invalidateQueries({ queryKey: ["attributes"] });
      qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });
}

export function useAssistantStatus() {
  return useQuery({
    queryKey: ["assistant", "status"],
    queryFn: () => apiFetch<AssistantStatusResponse>("/api/assistant/status"),
  });
}

export function useAssistantChat() {
  return useMutation({
    mutationFn: (messages: Array<{ role: "user" | "assistant"; content: string }>) =>
      apiFetch<AssistantChatResponse>("/api/assistant/chat", {
        method: "POST",
        body: JSON.stringify({ messages }),
      }),
  });
}

export function useAssistantFaq() {
  return useQuery({
    queryKey: ["assistant", "faq"],
    queryFn: () => apiFetch<FaqListResponse>("/api/assistant/faq"),
  });
}

export function useAssistantFaqAnswer() {
  return useMutation({
    mutationFn: (faqId: number) =>
      apiFetch<AssistantChatResponse>(`/api/assistant/faq/${faqId}`, {
        method: "POST",
      }),
  });
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(init?.headers as Record<string, string> | undefined),
  };

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        detail = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        detail = String(data.detail[0].msg);
      }
    } catch {
      // keep fallback detail
    }
    throw new ApiError(res.status, detail);
  }

  return (await res.json()) as T;
}

export interface Teacher {
  id: number;
  name: string;
  email: string;
  role: "super_admin" | "institute_admin" | "teacher";
  institute_id: number | null;
  institute_name: string | null;
  created_at: string;
}

export interface InstituteItem {
  id: number;
  name: string;
  code: string;
  status: "active" | "suspended";
  plan: "free" | "standard" | "enterprise";
  max_teachers: number;
  max_students: number;
  teacher_count: number;
  admin_count: number;
  student_count: number;
  support_access_enabled: boolean;
  support_access_expires_at: string | null;
  created_at: string;
}

export interface SuperAdminOverview {
  total_institutes: number;
  active_institutes: number;
  suspended_institutes: number;
  total_teachers: number;
  total_students: number;
  total_uploads: number;
  platform_config: {
    gemini_configured: boolean;
    gemini_model: string;
    enable_web_search: boolean;
    telegram_configured: boolean;
    fcm_configured: boolean;
  };
}

export interface InstituteOverview {
  institute: {
    id: number;
    name: string;
    code: string;
    status: string;
    plan: string;
    max_teachers: number;
    max_students: number;
    support_access_enabled: boolean;
    support_access_expires_at: string | null;
  };
  counts: {
    teachers: number;
    classes: number;
    students: number;
    uploads: number;
  };
}

export interface AuditLogItem {
  id: number;
  institute_id?: number | null;
  actor_email: string;
  actor_role: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ClassItem {
  id: number;
  name: string;
  section: string;
  academic_year: string;
  student_count: number;
  last_upload_at: string | null;
}

export interface AttributeItem {
  id: number;
  key: string;
  label: string;
  data_type: "number" | "text" | "date" | "percentage" | "currency" | "boolean";
  aliases: string[];
  is_core: boolean;
  created_at: string;
}

export interface StudentValueEntry {
  value_text: string | null;
  value_number: number | null;
  value_date: string | null;
  period_label: string | null;
  upload_id: number;
  created_at: string;
}

export interface StudentRow {
  id: number;
  class_id: number;
  class_name: string;
  student_code: string;
  full_name: string;
  telegram_id: string | null;
  telegram_linked?: boolean;
  values: Record<string, StudentValueEntry>;
}

export interface StudentsPageResponse {
  items: StudentRow[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  periods: string[];
}

export interface ParameterHistoryEntry {
  id: number;
  value_text: string | null;
  value_number: number | null;
  value_date: string | null;
  period_label: string | null;
  upload_id: number;
  source_filename: string;
  created_at: string;
}

export interface StudentProfileParameter {
  attribute_id: number;
  key: string;
  label: string;
  data_type: "number" | "text" | "date" | "percentage" | "currency" | "boolean";
  is_core: boolean;
  latest: ParameterHistoryEntry | null;
  history: ParameterHistoryEntry[];
}

export interface StudentProfile {
  id: number;
  class_id: number;
  class_name: string;
  academic_year: string;
  student_code: string;
  full_name: string;
  telegram_id: string | null;
  telegram_linked?: boolean;
  parameters: StudentProfileParameter[];
}

export interface UploadListItem {
  id: number;
  class_id: number;
  class_name: string;
  period_label: string | null;
  filename: string;
  file_type: string;
  status: "pending_review" | "committed" | "failed" | "undone";
  counts: {
    total_rows?: number;
    matched_rows?: number;
    unmatched_rows?: number;
    values_to_write?: number;
    skipped_cells?: number;
    new_attributes?: number;
  };
  commit_result?: {
    rows_written: number;
    values_written: number;
    attributes_created: number;
    students_created: number;
  } | null;
  undo_result?: {
    values_deleted: number;
    attributes_deleted: number;
    students_deleted: number;
  } | null;
  warnings: string[];
  error?: string | null;
  created_at: string;
}

export interface UploadPreviewMapping {
  column_key: string;
  raw_header: string;
  status: "matched" | "suggested" | "new";
  target_attribute_key: string;
  target_label: string;
  data_type: string;
  match_method: string;
  confidence: number;
}

export interface UploadPreview {
  upload_id: number;
  class_id: number;
  period_label: string | null;
  filename: string;
  file_type: string;
  status: string;
  counts: {
    total_rows: number;
    matched_rows: number;
    unmatched_rows: number;
    values_to_write: number;
    skipped_cells: number;
    new_attributes: number;
  };
  mappings: UploadPreviewMapping[];
  new_attributes: Array<{
    column_key: string;
    key: string;
    label: string;
    data_type: string;
  }>;
  sample_rows: Array<{
    row_number: number;
    student_code: string;
    full_name: string;
    values: Record<string, string | null>;
  }>;
  unmatched_rows: Array<{
    row_number: number;
    student_code: string;
    full_name: string;
    reason: string;
  }>;
  warnings: string[];
  created_at: string;
}

export interface UploadCommitResult {
  upload_id: number;
  status: string;
  rows_written: number;
  values_written: number;
  attributes_created: number;
  students_created: number;
  warnings: string[];
}

export interface AssistantStatusResponse {
  configured: boolean;
  message: string | null;
  suggested_questions: string[];
  suggested_question_groups?: {
    records: string[];
    general: string[];
  };
  attributes: AttributeItem[];
}

export interface FaqEntry {
  id: number;
  category: string;
  question: string;
  answer: string;
  keywords: string[];
}

export interface FaqCategoryGroup {
  category: string;
  items: FaqEntry[];
}

export interface FaqListResponse {
  items: FaqEntry[];
  categories: FaqCategoryGroup[];
}

export interface AssistantChatResponse {
  configured: boolean;
  answer: string;
  source?: "database" | "llm" | "builtin";
  faq_id?: number | null;
  question?: string;
  llm_unavailable?: boolean;
  offline_suggestions?: Array<{ id: number; question: string }>;
  based_on?: string[];
  tool_calls_made: Array<{
    name: string;
    arguments: Record<string, unknown>;
    result: unknown;
  }>;
}

type BadgeVariant =
  | "committed"
  | "matched"
  | "pending_review"
  | "suggested"
  | "failed"
  | "undone"
  | "new"
  | "neutral";

const STYLES: Record<BadgeVariant, string> = {
  committed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  matched: "bg-emerald-50 text-emerald-800 border-emerald-200",
  pending_review: "bg-amber-50 text-amber-800 border-amber-200",
  suggested: "bg-amber-50 text-amber-800 border-amber-200",
  failed: "bg-red-50 text-red-800 border-red-200",
  undone: "bg-gray-100 text-gray-700 border-gray-200",
  new: "bg-[#1F3A5F]/10 text-[#1F3A5F] border-[#1F3A5F]/20",
  neutral: "bg-gray-100 text-gray-700 border-gray-200",
};

const LABELS: Record<string, string> = {
  committed: "Committed",
  matched: "Matched",
  pending_review: "Pending review",
  suggested: "Suggested",
  failed: "Failed",
  undone: "Undone",
  new: "New parameter",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const variant = (status in STYLES ? status : "neutral") as BadgeVariant;
  const text = label ?? LABELS[status] ?? status;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${STYLES[variant]}`}
    >
      {text}
    </span>
  );
}

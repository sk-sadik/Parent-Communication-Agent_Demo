export function formatAttributeValue(
  valueText: string | null | undefined,
  valueNumber: number | null | undefined,
  valueDate: string | null | undefined,
  dataType: string
): string {
  if (valueText == null && valueNumber == null && valueDate == null) {
    return "—";
  }

  if (dataType === "percentage" && valueNumber != null) {
    const numStr = Number.isInteger(valueNumber) ? String(valueNumber) : valueNumber.toFixed(1).replace(/\.0$/, "");
    return `${numStr}%`;
  }

  if (dataType === "currency" && valueNumber != null) {
    const formatted = valueNumber.toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    });
    return `₹${formatted}`;
  }

  if (dataType === "number" && valueNumber != null) {
    return valueNumber.toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    });
  }

  if (dataType === "date" && valueDate) {
    return valueDate;
  }

  return valueText ?? (valueNumber != null ? String(valueNumber) : "—");
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

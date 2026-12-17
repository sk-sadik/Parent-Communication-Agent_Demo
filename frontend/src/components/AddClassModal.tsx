import { FormEvent, useState } from "react";
import { X } from "lucide-react";
import { useCreateClass } from "../api/hooks";
import { ApiError } from "../api/client";

export function AddClassModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [academicYear, setAcademicYear] = useState("2026-2027");
  const [validationError, setValidationError] = useState<string | null>(null);
  const createClass = useCreateClass();

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setValidationError("Class name is required.");
      return;
    }
    setValidationError(null);
    try {
      await createClass.mutateAsync({
        name: name.trim(),
        section: section.trim(),
        academic_year: academicYear.trim() || "2026-2027",
      });
      setName("");
      setSection("");
      onClose();
    } catch (err) {
      setValidationError(err instanceof ApiError ? err.detail : "Could not create class.");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-class-title"
    >
      <div className="bg-white border border-[#E5E7EB] rounded-[6px] shadow-lg w-full max-w-md">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5E7EB]">
          <h2 id="add-class-title" className="text-base font-semibold text-[#1F2937]">
            Add class
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-gray-500 hover:text-[#1F2937] rounded focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
            aria-label="Close modal"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {validationError && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-[4px] px-3 py-2">
              {validationError}
            </div>
          )}

          <div>
            <label htmlFor="class-name" className="block text-sm font-medium text-[#1F2937] mb-1">
              Class name
            </label>
            <input
              id="class-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Grade 10"
              className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="class-section" className="block text-sm font-medium text-[#1F2937] mb-1">
                Section
              </label>
              <input
                id="class-section"
                type="text"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                placeholder="B"
                className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="class-year" className="block text-sm font-medium text-[#1F2937] mb-1">
                Academic year
              </label>
              <input
                id="class-year"
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026-2027"
                className="w-full h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createClass.isPending}
              className="h-9 px-4 text-sm font-medium text-white bg-[#1F3A5F] rounded-[4px] hover:bg-[#162B47] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
            >
              {createClass.isPending ? "Creating..." : "Create class"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

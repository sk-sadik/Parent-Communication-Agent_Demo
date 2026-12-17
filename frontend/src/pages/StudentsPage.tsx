import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ColumnDef,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowUpDown, Check, ChevronLeft, ChevronRight, Columns3, Copy, Search } from "lucide-react";
import { StudentRow } from "../api/client";
import { useAttributes, useClasses, useStudents } from "../api/hooks";
import { TableSkeleton } from "../components/Skeleton";
import { formatAttributeValue } from "../lib/format";

const NUMERIC_TYPES = new Set(["number", "percentage", "currency"]);

export function StudentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const classesQuery = useClasses();
  const attributesQuery = useAttributes();

  const classes = classesQuery.data ?? [];
  const attributes = attributesQuery.data?.items ?? [];

  const paramClassId = Number(searchParams.get("classId") || "");
  const [selectedClassId, setSelectedClassId] = useState<number | undefined>(
    Number.isFinite(paramClassId) && paramClassId > 0 ? paramClassId : undefined
  );
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("");
  const [page, setPage] = useState(1);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [chooserOpen, setChooserOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyTelegramId = (e: React.MouseEvent, telegramId: string) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(telegramId);
    setCopiedId(telegramId);
    setTimeout(() => setCopiedId((prev) => (prev === telegramId ? null : prev)), 1500);
  };

  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  const studentsQuery = useStudents({
    classId: selectedClassId,
    search,
    period,
    page,
    pageSize: 25,
  });

  const rows = studentsQuery.data?.items ?? [];
  const total = studentsQuery.data?.total ?? 0;
  const totalPages = studentsQuery.data?.total_pages ?? 1;
  const periods = studentsQuery.data?.periods ?? [];

  const columns = useMemo<ColumnDef<StudentRow>[]>(() => {
    const baseCols: ColumnDef<StudentRow>[] = [
      {
        accessorKey: "student_code",
        header: "Code",
        cell: (info) => (
          <span className="font-medium text-[#1F3A5F] tabular-nums">
            {String(info.getValue())}
          </span>
        ),
      },
      {
        accessorKey: "full_name",
        header: "Student name",
        cell: (info) => (
          <span className="font-medium text-[#1F2937]">{String(info.getValue())}</span>
        ),
      },
      {
        accessorKey: "telegram_id",
        header: "Telegram ID",
        cell: (info) => {
          const val = info.getValue() as string | null;
          if (!val) return <span className="text-gray-400">—</span>;
          const isCopied = copiedId === val;
          const linked = info.row.original.telegram_linked;
          return (
            <div className="inline-flex items-center gap-1.5">
              <span className="font-mono text-xs text-[#1F2937] bg-[#F7F8FA] border border-[#E5E7EB] px-2 py-0.5 rounded-[4px] tabular-nums">
                {val}
              </span>
              {linked && (
                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                  Linked
                </span>
              )}
              <button
                type="button"
                onClick={(e) => handleCopyTelegramId(e, val)}
                title="Copy Telegram ID for parent bot /start"
                aria-label={`Copy Telegram ID ${val}`}
                className="p-1 text-gray-400 hover:text-[#1F3A5F] rounded focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
              >
                {isCopied ? (
                  <Check size={16} strokeWidth={1.5} className="text-emerald-700" />
                ) : (
                  <Copy size={16} strokeWidth={1.5} />
                )}
              </button>
            </div>
          );
        },
      },
    ];

    const dynamicCols: ColumnDef<StudentRow>[] = attributes.map((attr) => {
      const isNumeric = NUMERIC_TYPES.has(attr.data_type);
      return {
        id: `attr_${attr.key}`,
        header: attr.label,
        accessorFn: (row) => {
          const entry = row.values[attr.key];
          if (!entry) return null;
          return isNumeric ? (entry.value_number ?? entry.value_text) : entry.value_text;
        },
        cell: ({ row }) => {
          const entry = row.original.values[attr.key];
          const formatted = formatAttributeValue(
            entry?.value_text,
            entry?.value_number,
            entry?.value_date,
            attr.data_type
          );
          return (
            <span className={isNumeric ? "tabular-nums block text-right" : "block truncate max-w-[220px]"}>
              {formatted}
            </span>
          );
        },
        meta: { isNumeric, attrLabel: attr.label },
      };
    });

    return [...baseCols, ...dynamicCols];
  }, [attributes, copiedId]);

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const handleClassChange = (val: string) => {
    const id = val ? Number(val) : undefined;
    setSelectedClassId(id);
    setPage(1);
    setPeriod("");
    if (id) {
      setSearchParams({ classId: String(id) });
    } else {
      setSearchParams({});
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-3 flex flex-wrap items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="students-class" className="sr-only">
              Class
            </label>
            <select
              id="students-class"
              value={selectedClassId ?? ""}
              onChange={(e) => handleClassChange(e.target.value)}
              className="h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            >
              <option value="">All classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} {cls.section}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search
              size={16}
              strokeWidth={1.5}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search code, name, or Telegram ID"
              aria-label="Search students"
              className="h-9 pl-8 pr-3 w-56 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="students-period" className="sr-only">
              Period
            </label>
            <select
              id="students-period"
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value);
                setPage(1);
              }}
              className="h-9 px-3 bg-white border border-[#E5E7EB] rounded-[4px] text-sm text-[#1F2937] focus:border-[#1F3A5F] focus:outline-none"
            >
              <option value="">Latest (all periods)</option>
              {periods.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setChooserOpen((v) => !v)}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#1F2937] bg-white border border-[#E5E7EB] rounded-[4px] hover:bg-[#F7F8FA] focus-visible:outline-2 focus-visible:outline-[#1F3A5F]"
          >
            <Columns3 size={16} strokeWidth={1.5} />
            <span>Columns</span>
          </button>

          {chooserOpen && (
            <div className="absolute right-0 mt-1 w-56 bg-white border border-[#E5E7EB] rounded-[6px] shadow-md p-2 z-30 max-h-72 overflow-y-auto">
              <div className="px-2 py-1 text-xs font-semibold text-gray-500 border-b border-[#E5E7EB] mb-1">
                Visible columns
              </div>
              {table.getAllLeafColumns().map((col) => (
                <label
                  key={col.id}
                  className="flex items-center gap-2 px-2 py-1.5 text-sm text-[#1F2937] hover:bg-[#F7F8FA] rounded-[4px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={col.getIsVisible()}
                    onChange={col.getToggleVisibilityHandler()}
                    className="accent-[#1F3A5F]"
                  />
                  <span className="truncate">{String(col.columnDef.header)}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {studentsQuery.isLoading || attributesQuery.isLoading ? (
        <TableSkeleton rows={8} cols={6} />
      ) : studentsQuery.isError ? (
        <div className="bg-white border border-red-200 rounded-[6px] p-4 text-sm text-red-700">
          Unable to load students. Please try again.
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] p-6 text-sm text-gray-600">
          No students match the selected filters.
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-hidden">
          <div className="overflow-x-auto max-h-[640px]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[#F7F8FA] border-b border-[#E5E7EB]">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => {
                      const meta = header.column.columnDef.meta as
                        | { isNumeric?: boolean }
                        | undefined;
                      return (
                        <th
                          key={header.id}
                          className={`py-2.5 px-4 text-xs font-medium text-gray-600 whitespace-nowrap select-none ${
                            meta?.isNumeric ? "text-right" : "text-left"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className={`inline-flex items-center gap-1 hover:text-[#1F2937] focus-visible:outline-2 focus-visible:outline-[#1F3A5F] ${
                              meta?.isNumeric ? "flex-row-reverse" : ""
                            }`}
                          >
                            <span>
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                            </span>
                            <ArrowUpDown size={16} strokeWidth={1.5} className="text-gray-400" />
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate(`/students/${row.original.id}`)}
                    className="h-10 hover:bg-[#F7F8FA] cursor-pointer"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 whitespace-nowrap">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2.5 border-t border-[#E5E7EB] bg-white flex items-center justify-between text-xs text-gray-600">
            <div className="tabular-nums">
              {total} total students · Page {page} of {totalPages}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 inline-flex items-center gap-1 border border-[#E5E7EB] rounded-[4px] bg-white text-[#1F2937] disabled:opacity-40 hover:bg-[#F7F8FA]"
              >
                <ChevronLeft size={16} strokeWidth={1.5} />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 inline-flex items-center gap-1 border border-[#E5E7EB] rounded-[4px] bg-white text-[#1F2937] disabled:opacity-40 hover:bg-[#F7F8FA]"
              >
                <span>Next</span>
                <ChevronRight size={16} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

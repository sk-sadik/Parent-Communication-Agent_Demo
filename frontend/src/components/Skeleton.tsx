export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[6px] overflow-hidden">
      <div className="border-b border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 flex gap-4">
        {Array.from({ length: cols }).map((_, idx) => (
          <div key={idx} className="h-3.5 bg-gray-200 rounded w-24 animate-pulse" />
        ))}
      </div>
      <div className="divide-y divide-[#E5E7EB]">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="px-4 py-2.5 flex gap-4 items-center">
            {Array.from({ length: cols }).map((_, cIdx) => (
              <div
                key={cIdx}
                className="h-3.5 bg-gray-100 rounded animate-pulse"
                style={{ width: cIdx === 0 ? "72px" : cIdx === 1 ? "140px" : "96px" }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white border border-[#E5E7EB] rounded-[6px] p-4 space-y-3">
          <div className="h-4 bg-gray-200 rounded w-32 animate-pulse" />
          <div className="h-3 bg-gray-100 rounded w-24 animate-pulse" />
          <div className="h-8 bg-gray-100 rounded w-28 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

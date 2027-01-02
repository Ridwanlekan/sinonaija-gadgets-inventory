'use client';

import { PAGE_SIZE_OPTIONS, pageWindow, type PageSize } from '@/lib/pagination';

type PaginationProps = {
  page: number;
  pageSize: PageSize;
  totalItems: number;
  totalPages: number;
  from: number;
  to: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: PageSize) => void;
};

export default function Pagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  from,
  to,
  onPageChange,
  onPageSizeChange,
}: PaginationProps) {
  const pages = pageWindow(page, totalPages);
  const buttonClass =
    'rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-semibold hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 bg-stone-50/70 px-5 py-3 text-xs text-stone-600">
      <div>
        Showing <strong>{from}–{to}</strong> of <strong>{totalItems}</strong>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span>Rows per page</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSize)}
            className="rounded-lg border border-stone-300 bg-white px-2 py-1 font-semibold"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <span>
          Page <strong>{page}</strong> of <strong>{totalPages}</strong>
        </span>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={page <= 1}
            className={buttonClass}
            aria-label="First page"
          >
            «
          </button>
          <button
            type="button"
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            className={buttonClass}
          >
            Prev
          </button>

          {pages.map((value, index) =>
            value === 'ellipsis' ? (
              <span key={`gap-${index}`} className="px-1">
                …
              </span>
            ) : (
              <button
                key={value}
                type="button"
                onClick={() => onPageChange(value)}
                aria-current={value === page ? 'page' : undefined}
                className={
                  value === page
                    ? 'rounded-lg border border-stone-950 bg-stone-950 px-2.5 py-1 font-semibold text-white'
                    : buttonClass
                }
              >
                {value}
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            className={buttonClass}
          >
            Next
          </button>
          <button
            type="button"
            onClick={() => onPageChange(totalPages)}
            disabled={page >= totalPages}
            className={buttonClass}
            aria-label="Last page"
          >
            »
          </button>
        </div>
      </div>
    </div>
  );
}

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];

export type PageSlice<T> = {
  page: number;
  pageSize: PageSize;
  totalItems: number;
  totalPages: number;
  from: number;
  to: number;
  items: T[];
};

function normalizePageSize(pageSize: number): PageSize {
  return PAGE_SIZE_OPTIONS.includes(pageSize as PageSize)
    ? (pageSize as PageSize)
    : 20;
}

export function paginate<T>(
  items: T[],
  requestedPage: number,
  requestedPageSize: number
): PageSlice<T> {
  const pageSize = normalizePageSize(requestedPageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(
    Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1),
    totalPages
  );
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, totalItems);

  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    from: totalItems === 0 ? 0 : start + 1,
    to: end,
    items: items.slice(start, end),
  };
}

export function pageWindow(
  page: number,
  totalPages: number
): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const visible = new Set<number>([1, totalPages, page - 1, page, page + 1]);

  if (page <= 3) {
    [2, 3, 4].forEach((value) => visible.add(value));
  }

  if (page >= totalPages - 2) {
    [totalPages - 3, totalPages - 2, totalPages - 1].forEach((value) =>
      visible.add(value)
    );
  }

  const sorted = [...visible]
    .filter((value) => value >= 1 && value <= totalPages)
    .sort((a, b) => a - b);

  const result: (number | 'ellipsis')[] = [];
  sorted.forEach((value, index) => {
    if (index > 0 && value - sorted[index - 1] > 1) {
      result.push('ellipsis');
    }
    result.push(value);
  });

  return result;
}

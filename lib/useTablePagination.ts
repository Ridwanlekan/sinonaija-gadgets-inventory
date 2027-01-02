'use client';

import { useEffect, useMemo, useState } from 'react';
import { paginate, type PageSize } from '@/lib/pagination';

export function useTablePagination<T>(items: T[], resetKey: string) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(20);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const slice = useMemo(
    () => paginate(items, page, pageSize),
    [items, page, pageSize]
  );

  useEffect(() => {
    if (page !== slice.page) {
      setPage(slice.page);
    }
  }, [page, slice.page]);

  return {
    ...slice,
    setPage,
    setPageSize,
  };
}

import { describe, expect, it } from 'vitest';
import { PAGE_SIZE_OPTIONS, paginate, pageWindow } from '@/lib/pagination';

describe('paginate', () => {
  const items = Array.from({ length: 25 }, (_, index) => index + 1);

  it('returns the requested slice and page metadata', () => {
    const result = paginate(items, 2, 10);
    expect(result.items).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(result).toMatchObject({
      page: 2,
      pageSize: 10,
      totalItems: 25,
      totalPages: 3,
      from: 11,
      to: 20,
    });
  });

  it('clamps out-of-range pages and handles the final partial page', () => {
    expect(paginate(items, 99, 10)).toMatchObject({
      page: 3,
      from: 21,
      to: 25,
      items: [21, 22, 23, 24, 25],
    });
    expect(paginate(items, 0, 10).page).toBe(1);
  });

  it('handles empty lists and invalid page sizes', () => {
    expect(paginate([], 1, 20)).toMatchObject({
      page: 1,
      totalPages: 1,
      from: 0,
      to: 0,
      items: [],
    });
    expect(paginate(items, 1, 7).pageSize).toBe(20);
    expect(PAGE_SIZE_OPTIONS).toEqual([10, 20, 50, 100]);
  });
});

describe('pageWindow', () => {
  it('lists all pages for small result sets', () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('uses ellipses for large result sets around the current page', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 3, 4, 'ellipsis', 20]);
    expect(pageWindow(10, 20)).toEqual([
      1,
      'ellipsis',
      9,
      10,
      11,
      'ellipsis',
      20,
    ]);
    expect(pageWindow(20, 20)).toEqual([
      1,
      'ellipsis',
      17,
      18,
      19,
      20,
    ]);
  });
});

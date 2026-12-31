import { describe, expect, it } from 'vitest';
import {
  inventorySpecsSummary,
  receiptPdfFilename,
  statusBadgeClass,
  statusLabel,
} from '@/lib/inventory';

describe('receiptPdfFilename', () => {
  it('uses buyers name followed by receipt number', () => {
    expect(receiptPdfFilename('Ada Okafor', 'SNG-2026-00001')).toBe(
      'ada-okafor-sng-2026-00001.pdf'
    );
  });

  it('normalizes punctuation, whitespace and casing', () => {
    expect(receiptPdfFilename('  Chidi / Bello & Sons  ', 'SNG/2026:7')).toBe(
      'chidi-bello-sons-sng-2026-7.pdf'
    );
  });

  it('falls back when either part is missing', () => {
    expect(receiptPdfFilename('', 'SNG-2026-00002')).toBe(
      'buyer-sng-2026-00002.pdf'
    );
    expect(receiptPdfFilename('Ada Okafor', null)).toBe('ada-okafor-receipt.pdf');
  });
});

describe('inventory display helpers', () => {
  it('labels known statuses and falls back cleanly', () => {
    expect(statusLabel('in_stock')).toBe('In stock');
    expect(statusLabel('custom')).toBe('custom');
    expect(statusBadgeClass('sold')).toContain('bg-');
  });

  it('summarizes specs from non-empty fields', () => {
    expect(
      inventorySpecsSummary({
        ram_gb: 8,
        storage_gb: 256,
        color: 'Black',
        sim_type: null,
        condition: 'Used',
      })
    ).toBe('8 GB RAM · 256 GB · Black · Used');
  });
});

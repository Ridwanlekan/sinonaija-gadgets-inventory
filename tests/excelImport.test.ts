import { existsSync } from 'fs';
import readExcelFile from 'read-excel-file/node';
import { describe, expect, it } from 'vitest';
import { analyzeWorkbook, mergeRows, parseSheet } from '@/lib/excelImport';

const header = [
  'Product Name',
  'Model Name',
  'Status',
  'Serial Number',
  'IME(s)',
  'Cost Price (HKD)',
  'Rate (HKD to naira)',
  'Selling Price (naira)',
  'Actual Selling Price (Naira)',
  'Shipment_Date',
];

describe('excel import parser', () => {
  it('normalizes headers, statuses, numbers and Excel serial dates', () => {
    const sheet = parseSheet('dec_2026', [
      header,
      [
        'iPhone',
        '15 Pro 256GB',
        ' Sold ',
        'SN123',
        '355123456789012',
        1200,
        1450,
        1900000,
        1850000,
        45931,
      ],
      ['HP EliteBook', '840 G10', 'Available ', 'SN456', null, 900, 1450, 1400000, null, '12/03/2025'],
    ]);

    expect(sheet.supported).toBe(true);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[0]).toMatchObject({
      product_name: 'iPhone 15 Pro 256GB',
      brand: 'Apple',
      category: 'phone',
      status: 'sold',
      serial_number: 'SN123',
      imei_1: '355123456789012',
      cost_price_hkd: 1200,
      selling_price_naira: 1900000,
      actual_selling_price_naira: 1850000,
      shipment_date: '2025-10-01',
      import_key: 'serial:SN123',
    });
    expect(sheet.rows[1]).toMatchObject({
      status: 'in_stock',
      category: 'laptop',
      shipment_date: '2025-03-12',
    });
  });

  it('marks sheets without status and product/model columns unsupported', () => {
    const sheet = parseSheet('Summary', [['Notes', 'Totals'], ['hello', 5]]);
    expect(sheet).toEqual({ name: 'Summary', supported: false, rows: [] });
  });

  it('merges duplicates by import key and prefers sold rows', () => {
    const sheets = analyzeWorkbook([
      {
        sheet: 'jan_2026',
        data: [
          header,
          ['iPhone', '15', 'in_stock', 'SN1', null, 1000, 1450, 1500000, null, null],
        ],
      },
      {
        sheet: 'dec_2026',
        data: [
          header,
          ['iPhone', '15 Pro', 'Sold', 'sn1', '355123456789012', 1000, 1450, 1500000, 1750000, null],
        ],
      },
    ]);

    const rows = sheets.flatMap((s) => s.rows);
    const merged = mergeRows(rows);

    expect(merged.duplicates).toBe(1);
    expect(merged.rows).toHaveLength(1);
    expect(merged.rows[0]).toMatchObject({
      status: 'sold',
      serial_number: 'sn1',
      actual_selling_price_naira: 1750000,
    });
  });
});

const samplePath =
  process.env.SAMPLE_WORKBOOK ??
  '/Users/raheemridwan/Downloads/gadget_inventory_admin.xlsx';

describe('legacy workbook integration', () => {
  it('parses the sample gadget_inventory_admin.xlsx when available', async () => {
    if (!existsSync(samplePath)) return;

    const sheets = await readExcelFile(samplePath);
    const parsed = analyzeWorkbook(sheets);
    const supportedRows = parsed
      .filter((sheet) => sheet.supported)
      .flatMap((sheet) => sheet.rows);
    const merged = mergeRows(supportedRows);

    expect(parsed.length).toBeGreaterThan(0);
    expect(supportedRows.length).toBeGreaterThan(0);
    expect(merged.rows.length).toBeLessThanOrEqual(supportedRows.length);
    expect(
      merged.rows.every((row) =>
        ['in_stock', 'reserved', 'sold', 'returned', 'damaged'].includes(
          row.status
        )
      )
    ).toBe(true);
    expect(new Set(merged.rows.map((row) => row.import_key)).size).toBe(
      merged.rows.length
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  calculateTransactionProfits,
  profitCsv,
  summarizeProfit,
  type SalesCostUnit,
  type SalesReceiptLine,
  type SalesReceiptRow,
} from '@/lib/sales';

const receipt: SalesReceiptRow = {
  id: 'r1',
  receipt_no: 'SNG-2026-00001',
  customer_name: 'Ada Okafor',
  total_amount: 450000,
  payment_status: 'paid',
  created_at: '2026-12-20T10:00:00.000Z',
};

const lines: SalesReceiptLine[] = [
  { id: 'l1', receipt_id: 'r1', quantity: 1, line_total: 450000 },
];

const units: SalesCostUnit[] = [
  { id: 'u1', receipt_id: 'r1', total_cost_naira: 300000 },
];

describe('calculateTransactionProfits', () => {
  it('computes revenue, landed cost, gross profit and margin', () => {
    const [result] = calculateTransactionProfits([receipt], lines, units);

    expect(result.revenue).toBe(450000);
    expect(result.costOfGoodsSold).toBe(300000);
    expect(result.grossProfit).toBe(150000);
    expect(result.marginPercent).toBeCloseTo(33.333, 2);
    expect(result.paidRevenue).toBe(450000);
    expect(result.outstanding).toBe(0);
    expect(result.uncostedLines).toBe(false);
  });

  it('sums multiple linked units and detects uncosted lines', () => {
    const multiLines: SalesReceiptLine[] = [
      { id: 'l1', receipt_id: 'r1', quantity: 1, line_total: 250000 },
      { id: 'l2', receipt_id: 'r1', quantity: 1, line_total: 200000 },
    ];
    const multiUnits: SalesCostUnit[] = [
      { id: 'u1', receipt_id: 'r1', total_cost_naira: 150000 },
      { id: 'u2', receipt_id: 'r1', total_cost_naira: 120000 },
    ];

    const [result] = calculateTransactionProfits(
      [receipt],
      multiLines,
      multiUnits
    );

    expect(result.costOfGoodsSold).toBe(270000);
    expect(result.grossProfit).toBe(180000);
    expect(result.linkedUnits).toBe(2);
    expect(result.lineQuantity).toBe(2);
    expect(result.uncostedLines).toBe(false);
  });

  it('flags receipts whose line quantity exceeds linked inventory units', () => {
    const [result] = calculateTransactionProfits(
      [receipt],
      [
        { id: 'l1', receipt_id: 'r1', quantity: 2, line_total: 450000 },
      ],
      units
    );

    expect(result.uncostedLines).toBe(true);
    expect(result.linkedUnits).toBe(1);
    expect(result.lineQuantity).toBe(2);
  });

  it('tracks outstanding amounts for unpaid receipts', () => {
    const unpaid: SalesReceiptRow = {
      ...receipt,
      payment_status: 'unpaid',
    };

    const [result] = calculateTransactionProfits([unpaid], lines, units);

    expect(result.paidRevenue).toBe(0);
    expect(result.outstanding).toBe(450000);
  });
});

describe('summarizeProfit', () => {
  it('aggregates totals, margin and uncosted transaction count', () => {
    const second: SalesReceiptRow = {
      ...receipt,
      id: 'r2',
      receipt_no: 'SNG-2026-00002',
      total_amount: 200000,
      payment_status: 'partial',
    };
    const transactions = calculateTransactionProfits(
      [receipt, second],
      [
        ...lines,
        { id: 'l2', receipt_id: 'r2', quantity: 1, line_total: 200000 },
      ],
      units
    );
    const summary = summarizeProfit(transactions);

    expect(summary.transactions).toBe(2);
    expect(summary.revenue).toBe(650000);
    expect(summary.costOfGoodsSold).toBe(300000);
    expect(summary.grossProfit).toBe(350000);
    expect(summary.paidRevenue).toBe(450000);
    expect(summary.outstanding).toBe(200000);
    expect(summary.marginPercent).toBeCloseTo(53.846, 2);
    expect(summary.uncostedTransactions).toBe(1);
  });
});

describe('profitCsv', () => {
  it('escapes quoted fields and exports profit columns', () => {
    const csv = profitCsv(
      calculateTransactionProfits(
        [{ ...receipt, customer_name: 'Okafor, "Ada"' }],
        lines,
        units
      )
    );
    const rows = csv.split('\r\n');

    expect(rows[0]).toContain('Gross profit (NGN)');
    expect(rows[1]).toContain('"Okafor, ""Ada"""');
    expect(rows[1]).toContain('150000.00');
  });
});


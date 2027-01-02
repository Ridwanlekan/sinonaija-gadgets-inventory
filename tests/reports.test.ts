import { describe, expect, it } from 'vitest';
import type { ExpenseRow } from '@/lib/expenses';
import {
  buildReportBuckets,
  filterTransactionsByDate,
  reportCsvRows,
  resolveReportPeriod,
  summarizeBuckets,
  topReportLineItems,
} from '@/lib/reports';
import { calculateTransactionProfits } from '@/lib/sales';

const transactions = calculateTransactionProfits(
  [
    {
      id: 'r1',
      receipt_no: 'SNG-2026-00001',
      customer_name: 'Ada',
      total_amount: 100000,
      payment_status: 'paid',
      created_at: '2026-12-21T10:00:00.000Z',
    },
    {
      id: 'r2',
      receipt_no: 'SNG-2026-00002',
      customer_name: 'Bola',
      total_amount: 50000,
      payment_status: 'unpaid',
      created_at: '2026-12-24T10:00:00.000Z',
    },
    {
      id: 'r3',
      receipt_no: 'SNG-2026-00003',
      customer_name: 'Chidi',
      total_amount: 20000,
      payment_status: 'paid',
      created_at: '2026-11-30T10:00:00.000Z',
    },
  ],
  [
    { id: 'l1', receipt_id: 'r1', quantity: 1, line_total: 100000 },
    { id: 'l2', receipt_id: 'r2', quantity: 2, line_total: 50000 },
    { id: 'l3', receipt_id: 'r3', quantity: 1, line_total: 20000 },
  ],
  [
    { id: 'u1', receipt_id: 'r1', total_cost_naira: 60000 },
    { id: 'u2', receipt_id: 'r2', total_cost_naira: 70000 },
    { id: 'u3', receipt_id: 'r3', total_cost_naira: 10000 },
  ]
);

const expenses: ExpenseRow[] = [
  {
    id: 'e1',
    expense_date: '2026-12-22',
    allocation_type: 'period',
    category: 'salary',
    description: 'Salary',
    vendor: null,
    amount_naira: 15000,
    payment_method: null,
    notes: null,
    created_by: 'u1',
    created_at: '2026-12-22T00:00:00Z',
  },
  {
    id: 'e2',
    expense_date: '2026-12-24',
    allocation_type: 'inventory_unit',
    category: 'repair_replacement',
    description: 'Screen replacement',
    vendor: null,
    amount_naira: 9000,
    payment_method: null,
    notes: null,
    created_by: 'u1',
    created_at: '2026-12-24T00:00:00Z',
  },
];

describe('resolveReportPeriod', () => {
  it('resolves weekly ranges Monday to Sunday and the previous week', () => {
    const period = resolveReportPeriod('weekly', '2026-12-24', 0);
    expect(period.startDate).toBe('2026-12-21');
    expect(period.endDate).toBe('2026-12-27');
    expect(period.previousStartDate).toBe('2026-12-14');
    expect(period.previousEndDate).toBe('2026-12-20');
    expect(period.label).toContain('Week of 21 Dec 2026');
  });

  it('resolves monthly ranges including leap-year February boundaries', () => {
    const period = resolveReportPeriod('monthly', '2024-03-15', -1);
    expect(period.startDate).toBe('2024-02-01');
    expect(period.endDate).toBe('2024-02-29');
    expect(period.previousStartDate).toBe('2024-01-01');
    expect(period.previousEndDate).toBe('2024-01-31');
    expect(period.label).toBe('February 2024');
  });

  it('resolves a single daily period and its previous day', () => {
    const period = resolveReportPeriod('daily', '2026-12-24', 0);
    expect(period.startDate).toBe('2026-12-24');
    expect(period.endDate).toBe('2026-12-24');
    expect(period.previousStartDate).toBe('2026-12-23');
    expect(period.previousEndDate).toBe('2026-12-23');
  });
});

describe('buildReportBuckets and summarizeBuckets', () => {
  it('builds contiguous daily buckets and ignores capitalised expenses', () => {
    const buckets = buildReportBuckets(
      transactions,
      expenses,
      'daily',
      '2026-12-21',
      '2026-12-24'
    );

    expect(buckets).toHaveLength(4);
    expect(buckets[0].key).toBe('2026-12-21');
    expect(buckets[0].revenue).toBe(100000);
    expect(buckets[0].grossProfit).toBe(40000);
    expect(buckets[1].periodExpenses).toBe(15000);
    expect(buckets[1].netProfit).toBe(-15000);
    expect(buckets[2].revenue).toBe(0);
    expect(buckets[3].revenue).toBe(50000);
    expect(buckets[3].outstanding).toBe(50000);
    expect(buckets[3].unitsSold).toBe(2);
    expect(buckets[3].periodExpenses).toBe(0);
    expect(buckets[3].netProfit).toBe(-20000);

    const summary = summarizeBuckets(buckets);
    expect(summary.receipts).toBe(2);
    expect(summary.unitsSold).toBe(3);
    expect(summary.revenue).toBe(150000);
    expect(summary.costOfGoodsSold).toBe(130000);
    expect(summary.grossProfit).toBe(20000);
    expect(summary.periodExpenses).toBe(15000);
    expect(summary.netProfit).toBe(5000);
    expect(summary.grossMarginPercent).toBeCloseTo(13.333, 2);
    expect(summary.netMarginPercent).toBeCloseTo(3.333, 2);
  });

  it('groups into weekly and monthly buckets across the selected range', () => {
    const weeks = buildReportBuckets(
      transactions,
      expenses,
      'weekly',
      '2026-11-30',
      '2026-12-27'
    );
    expect(weeks.map((bucket) => bucket.key)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);
    expect(weeks[3].revenue).toBe(150000);
    expect(weeks[3].periodExpenses).toBe(15000);

    const months = buildReportBuckets(
      transactions,
      expenses,
      'monthly',
      '2026-11-01',
      '2026-12-31'
    );
    expect(months.map((bucket) => bucket.key)).toEqual(['2026-11', '2026-12']);
    expect(months[0].revenue).toBe(20000);
    expect(months[1].receipts).toBe(2);
    expect(months[1].periodExpenses).toBe(15000);
  });
});

describe('filterTransactionsByDate and topReportLineItems', () => {
  it('filters receipts and aggregates the best-selling descriptions', () => {
    const previous = filterTransactionsByDate(
      transactions,
      '2026-11-01',
      '2026-11-30'
    );
    expect(previous).toHaveLength(1);
    expect(previous[0].id).toBe('r3');

    const lines = [
      {
        id: 'l1',
        receipt_id: 'r1',
        description: 'S22 screen',
        quantity: 1,
        line_total: 100000,
      },
      {
        id: 'l2',
        receipt_id: 'r2',
        description: 'S22 screen',
        quantity: 2,
        line_total: 50000,
      },
      {
        id: 'l3',
        receipt_id: 'r3',
        description: 'Older item',
        quantity: 1,
        line_total: 20000,
      },
    ];

    expect(
      topReportLineItems(lines, transactions, '2026-12-01', '2026-12-31')
    ).toEqual([
      { description: 'S22 screen', quantity: 3, revenue: 150000 },
    ]);
  });
});

describe('reportCsvRows', () => {
  it('exports period columns and a total row', () => {
    const buckets = buildReportBuckets(
      transactions,
      expenses,
      'daily',
      '2026-12-21',
      '2026-12-22'
    );
    const rows = reportCsvRows(buckets, summarizeBuckets(buckets));

    expect(rows[0]).toContain('Period');
    expect(rows[0]).toContain('Period overhead (NGN)');
    expect(rows[0]).toContain('Net profit (NGN)');
    expect(rows[1]).toContain('40000.00');
    expect(rows[rows.length - 1][0]).toBe('TOTAL');
    expect(rows[rows.length - 1][5]).toBe('100000.00');
  });
});

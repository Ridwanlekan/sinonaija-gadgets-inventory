import { describe, expect, it } from 'vitest';
import {
  buildDefaultExpenseSplits,
  calculateNetProfit,
  defaultAllocationForCategory,
  expenseCsvRows,
  expenseNeedsUnitReview,
  inferExpenseCategory,
  parseExpenseAmount,
  parseExpenseDate,
  parseExpensePaste,
  resolveInventoryItem,
  splitIdentifiers,
  summarizeExpenses,
  type ExpenseRow,
  type InventoryLookupItem,
} from '@/lib/expenses';
import { calculateTransactionProfits } from '@/lib/sales';

const expenses: ExpenseRow[] = [
  {
    id: 'e1',
    expense_date: '2027-01-05',
    allocation_type: 'inventory_unit',
    category: 'repair_replacement',
    description: 'S22 screen replacement',
    vendor: null,
    amount_naira: 1000,
    payment_method: null,
    notes: null,
    created_by: 'u1',
    created_at: '2027-01-05T00:00:00Z',
  },
  {
    id: 'e2',
    expense_date: '2027-01-06',
    allocation_type: 'period',
    category: 'salary',
    description: 'Salary',
    vendor: null,
    amount_naira: 500,
    payment_method: null,
    notes: null,
    created_by: 'u1',
    created_at: '2027-01-06T00:00:00Z',
  },
  {
    id: 'e3',
    expense_date: '2027-01-20',
    allocation_type: 'period',
    category: 'admin',
    description: 'Stationery',
    vendor: null,
    amount_naira: 300,
    payment_method: null,
    notes: null,
    created_by: 'u1',
    created_at: '2027-01-20T00:00:00Z',
  },
];

const transactions = calculateTransactionProfits(
  [
    {
      id: 'r1',
      receipt_no: 'SNG-2027-00001',
      customer_name: 'Ada',
      total_amount: 10000,
      payment_status: 'paid',
      created_at: '2027-01-06T10:00:00Z',
    },
  ],
  [],
  [{ id: 'i1', receipt_id: 'r1', total_cost_naira: 6000 }]
);

describe('summarizeExpenses', () => {
  it('separates capitalised unit costs from period overhead', () => {
    expect(summarizeExpenses(expenses)).toMatchObject({
      count: 3,
      total: 1800,
      capitalized: 1000,
      period: 800,
      byCategory: {
        repair_replacement: 1000,
        salary: 500,
        admin: 300,
      },
    });
  });
});

describe('calculateNetProfit', () => {
  it('subtracts only in-period overhead, not capitalised unit costs', () => {
    const impact = calculateNetProfit(transactions, expenses);
    expect(impact.gross.grossProfit).toBe(4000);
    expect(impact.periodExpenses).toBe(800);
    expect(impact.netProfit).toBe(3200);
    expect(impact.netMarginPercent).toBeCloseTo(32);
  });

  it('applies the date range to period overhead only', () => {
    const impact = calculateNetProfit(
      transactions,
      expenses,
      '2027-01-01',
      '2027-01-10'
    );
    expect(impact.periodExpenses).toBe(500);
    expect(impact.netProfit).toBe(3500);
  });
});

describe('category defaults and sheet parsing', () => {
  const items: InventoryLookupItem[] = [
    {
      id: '7597CCC5-4671-4090-B65A-06131727E358',
      item_code: 'SNG-INV-00001',
      product_name: 'Dell XPS 13 9370',
      serial_number: 'R52RB0BMQBE',
      imei_1: '354839162294535',
      imei_2: '358885582294536',
    },
  ];

  it('infers allocation and category from identifiers and description', () => {
    expect(inferExpenseCategory('S22 screen replacement', true)).toBe(
      'repair_replacement'
    );
    expect(inferExpenseCategory('Salary', false)).toBe('salary');
    expect(defaultAllocationForCategory('accessory')).toBe('inventory_unit');
    expect(defaultAllocationForCategory('salary')).toBe('period');
  });

  it('resolves IMEI, product ID, serial and item code', () => {
    expect(
      resolveInventoryItem('358885582294536', items)?.item_code
    ).toBe('SNG-INV-00001');
    expect(
      resolveInventoryItem('7597ccc5-4671-4090-b65a-06131727e358', items)?.id
    ).toBe('7597CCC5-4671-4090-B65A-06131727E358');
    expect(resolveInventoryItem('r52rb0bmqbe', items)?.item_code).toBe(
      'SNG-INV-00001'
    );
    expect(resolveInventoryItem('unknown', items)).toBeNull();
    expect(splitIdentifiers('354839162294535; 358885582294536')).toEqual([
      '354839162294535',
      '358885582294536',
    ]);
  });

  it('allocates one expense to a single unit even with dual IMEIs and reports unmatched IDs', () => {
    const result = buildDefaultExpenseSplits(
      ['354839162294535', '358885582294536', 'UNKNOWN'],
      125000,
      items
    );
    expect(result.unmatched).toEqual(['UNKNOWN']);
    expect(result.splits).toHaveLength(1);
    expect(result.splits[0]).toMatchObject({
      inventory_item_id: '7597CCC5-4671-4090-B65A-06131727E358',
      amount: 125000,
    });
  });

  it('flags part/accessory rows that lack a unit identifier for review', () => {
    expect(expenseNeedsUnitReview('Keyboard dell XPS 13 9370', false)).toBe(true);
    expect(expenseNeedsUnitReview('Salary', false)).toBe(false);
    expect(expenseNeedsUnitReview('Logistics fee: to and fro', false)).toBe(false);
    expect(
      expenseNeedsUnitReview('Keyboard dell XPS 13 9370', true)
    ).toBe(false);
  });

  it('parses dd/mm/yyyy dates, naira amounts and tab-separated sample rows', () => {
    expect(parseExpenseDate('28/11/2026')).toBe('2026-11-28');
    expect(parseExpenseDate('31/02/2026')).toBeNull();
    expect(parseExpenseAmount('₦125,000')).toBe(125000);

    const paste = [
      'S/N\tDate\tIME(s)/Product ID\tDevice Description\tAmount',
      '1\t28/11/2026\t354839162294535; 358885582294536\tS22 screen replacement:\t125000',
      '5\t24/12/2026\t-\tSalary\t80000',
    ].join('\n');

    const parsed = parseExpensePaste(paste);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      expense_date: '2026-11-28',
      identifiers: ['354839162294535', '358885582294536'],
      description: 'S22 screen replacement:',
      amount_naira: 125000,
      errors: [],
    });
    expect(parsed[1]).toMatchObject({
      expense_date: '2026-12-24',
      identifiers: [],
      description: 'Salary',
      amount_naira: 80000,
      errors: [],
    });
  });
});

describe('expenseCsvRows', () => {
  it('includes allocation labels and linked inventory item codes', () => {
    const rows = expenseCsvRows(
      [expenses[0]],
      new Map([
        [
          'e1',
          [
            {
              expense_id: 'e1',
              inventory_item_id: 'i1',
              amount_naira: 1000,
            },
          ],
        ],
      ]),
      new Map([['i1', 'SNG-INV-00001']])
    );
    expect(rows[0]).toContain('Allocation');
    expect(rows[0]).toContain('Inventory item(s)');
    expect(rows[1]).toEqual([
      '2027-01-05',
      'Capitalised to stock',
      'Repair / replacement',
      'S22 screen replacement',
      'SNG-INV-00001',
      '',
      '1000.00',
      '',
      '',
    ]);
  });
});

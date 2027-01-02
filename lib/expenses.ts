import { summarizeProfit, type TransactionProfit } from '@/lib/sales';

export const EXPENSE_CATEGORIES = [
  'repair_replacement',
  'accessory',
  'unit_logistics',
  'salary',
  'rent',
  'utilities',
  'marketing',
  'admin',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_ALLOCATION_TYPES = ['inventory_unit', 'period'] as const;

export type ExpenseAllocationType = (typeof EXPENSE_ALLOCATION_TYPES)[number];

export type ExpenseRow = {
  id: string;
  expense_date: string;
  allocation_type: string;
  category: string;
  description: string;
  vendor: string | null;
  amount_naira: number;
  payment_method: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at?: string;
};

export type ExpenseAllocationRow = {
  id?: string;
  expense_id: string;
  inventory_item_id: string;
  amount_naira: number;
};

export type InventoryLookupItem = {
  id: string;
  item_code: string | null;
  product_name: string;
  serial_number: string | null;
  imei_1: string | null;
  imei_2: string | null;
};

export type ExpenseTotals = {
  count: number;
  total: number;
  capitalized: number;
  period: number;
  byCategory: Record<ExpenseCategory, number>;
};

export type ExpenseImpact = {
  gross: ReturnType<typeof summarizeProfit>;
  periodExpenses: number;
  totalExpenses: number;
  netProfit: number;
  netMarginPercent: number;
};

export type ParsedExpenseRow = {
  rowNumber: number;
  expense_date: string | null;
  identifiers: string[];
  description: string;
  amount_naira: number | null;
  errors: string[];
};

const asNumber = (value: number | string | null | undefined) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const categoryLabels: Record<string, string> = {
  repair_replacement: 'Repair / replacement',
  accessory: 'Accessory',
  unit_logistics: 'Unit logistics',
  salary: 'Salary',
  rent: 'Rent',
  utilities: 'Utilities',
  marketing: 'Marketing',
  admin: 'Admin',
  other: 'Other',
};

const allocationLabels: Record<string, string> = {
  inventory_unit: 'Capitalised to stock',
  period: 'Period overhead',
};

const categoryAllocation: Record<ExpenseCategory, ExpenseAllocationType> = {
  repair_replacement: 'inventory_unit',
  accessory: 'inventory_unit',
  unit_logistics: 'inventory_unit',
  salary: 'period',
  rent: 'period',
  utilities: 'period',
  marketing: 'period',
  admin: 'period',
  other: 'period',
};

export function expenseCategoryLabel(category: string): string {
  return categoryLabels[category] ?? category;
}

export function expenseCategoryBadgeClass(category: string): string {
  const classes: Record<string, string> = {
    repair_replacement: 'bg-rose-100 text-rose-800',
    accessory: 'bg-sky-100 text-sky-800',
    unit_logistics: 'bg-indigo-100 text-indigo-800',
    salary: 'bg-amber-100 text-amber-800',
    rent: 'bg-purple-100 text-purple-800',
    utilities: 'bg-teal-100 text-teal-800',
    marketing: 'bg-pink-100 text-pink-800',
    admin: 'bg-stone-200 text-stone-800',
    other: 'bg-stone-100 text-stone-700',
  };
  return classes[category] ?? 'bg-stone-100 text-stone-700';
}

export function expenseAllocationLabel(allocationType: string): string {
  return allocationLabels[allocationType] ?? allocationType;
}

export function defaultAllocationForCategory(
  category: string
): ExpenseAllocationType {
  return categoryAllocation[category as ExpenseCategory] ?? 'period';
}

export function inferExpenseCategory(
  description: string,
  hasIdentifiers: boolean
): ExpenseCategory {
  const text = description.toLowerCase();

  if (!hasIdentifiers) {
    if (text.includes('salary') || text.includes('wages')) return 'salary';
    if (text.includes('rent')) return 'rent';
    if (text.includes('electric') || text.includes('utility') || text.includes('data'))
      return 'utilities';
    if (text.includes('ads') || text.includes('marketing')) return 'marketing';
    return 'admin';
  }

  if (
    text.includes('screen') ||
    text.includes('keyboard') ||
    text.includes('motherboard') ||
    text.includes('battery') ||
    text.includes('replace') ||
    text.includes('restore') ||
    text.includes('repair')
  ) {
    return 'repair_replacement';
  }
  if (text.includes('charger') || text.includes('accessory')) return 'accessory';
  if (text.includes('logistics') || text.includes('delivery')) {
    return 'unit_logistics';
  }
  return 'repair_replacement';
}

export function expenseNeedsUnitReview(
  description: string,
  hasIdentifiers: boolean
): boolean {
  if (hasIdentifiers) return false;
  if (inferExpenseCategory(description, false) !== 'admin') return false;
  return /keyboard|screen|battery|motherboard|charger|repair|replacement|dell|xps|latitude|samsung|s22|iphone|lenovo|hp\b|restore|accessory|accessories/i.test(
    description
  );
}

export function summarizeExpenses(expenses: ExpenseRow[]): ExpenseTotals {
  const byCategory = Object.fromEntries(
    EXPENSE_CATEGORIES.map((category) => [category, 0])
  ) as Record<ExpenseCategory, number>;

  let total = 0;
  let capitalized = 0;
  let period = 0;

  for (const expense of expenses) {
    const amount = asNumber(expense.amount_naira);
    total += amount;

    if (expense.allocation_type === 'inventory_unit') {
      capitalized += amount;
    } else {
      period += amount;
    }

    if (expense.category in byCategory) {
      byCategory[expense.category as ExpenseCategory] += amount;
    }
  }

  return { count: expenses.length, total, capitalized, period, byCategory };
}

export function calculateNetProfit(
  transactions: TransactionProfit[],
  expenses: ExpenseRow[],
  startDate = '',
  endDate = ''
): ExpenseImpact {
  const gross = summarizeProfit(transactions);
  let periodExpenses = 0;

  for (const expense of expenses) {
    if (expense.allocation_type !== 'period') continue;

    const expenseDate = String(expense.expense_date).slice(0, 10);
    if (startDate && expenseDate < startDate) continue;
    if (endDate && expenseDate > endDate) continue;

    periodExpenses += asNumber(expense.amount_naira);
  }

  const netProfit = gross.grossProfit - periodExpenses;

  return {
    gross,
    periodExpenses,
    totalExpenses: periodExpenses,
    netProfit,
    netMarginPercent:
      gross.revenue > 0 ? (netProfit / gross.revenue) * 100 : 0,
  };
}

export function splitIdentifiers(text: string): string[] {
  return text
    .split(/[;,\n\t]+|\s{2,}/)
    .map((part) => part.trim())
    .filter((part) => part && part !== '-');
}

export function resolveInventoryItem(
  identifier: string,
  items: InventoryLookupItem[]
): InventoryLookupItem | null {
  const token = identifier.trim().toUpperCase();
  if (!token) return null;

  return (
    items.find((item) =>
      [item.imei_1, item.imei_2, item.serial_number, item.item_code, item.id].some(
        (value) => value && String(value).trim().toUpperCase() === token
      )
    ) ?? null
  );
}

export function parseExpenseDate(value: string): string | null {
  const text = value.trim();
  const dmy = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return text;
  }

  return null;
}

export function parseExpenseAmount(value: string): number | null {
  const cleaned = value.replace(/[₦,\s]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function splitPasteLine(line: string): string[] {
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim());
  }

  const cells: string[] = [];
  let current = '';
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseExpensePaste(text: string): ParsedExpenseRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const rows: ParsedExpenseRow[] = [];

  lines.forEach((line, index) => {
    const cells = splitPasteLine(line);
    const normalized = cells.join(' ').toLowerCase();
    if (index === 0 && normalized.includes('date') && normalized.includes('amount')) {
      return;
    }

    const hasSerial = /^\d+$/.test(cells[0] ?? '') && !!parseExpenseDate(cells[1] ?? '');
    const values = hasSerial ? cells.slice(1) : cells;
    const rawDate = values[0] ?? '';
    const rawIdentifiers = values[1] ?? '';
    const description = values[2] ?? '';
    const rawAmount = values[3] ?? '';

    const expense_date = parseExpenseDate(rawDate);
    const identifiers = splitIdentifiers(rawIdentifiers);
    const amount_naira = parseExpenseAmount(rawAmount);
    const errors: string[] = [];

    if (!expense_date) errors.push('Invalid date');
    if (!description) errors.push('Missing description');
    if (amount_naira == null) errors.push('Invalid amount');

    rows.push({
      rowNumber: index + 1,
      expense_date,
      identifiers,
      description,
      amount_naira,
      errors,
    });
  });

  return rows;
}

export type ExpenseSplit = {
  inventory_item_id: string;
  item_label: string;
  amount: number;
};

export function buildDefaultExpenseSplits(
  identifiers: string[],
  amount: number,
  items: InventoryLookupItem[]
): { splits: ExpenseSplit[]; unmatched: string[] } {
  const uniqueItems: InventoryLookupItem[] = [];
  const seen = new Set<string>();
  const unmatched: string[] = [];

  for (const token of identifiers) {
    const item = resolveInventoryItem(token, items);
    if (!item) {
      unmatched.push(token);
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    uniqueItems.push(item);
  }

  if (!Number.isFinite(amount) || amount <= 0 || uniqueItems.length === 0) {
    return { splits: [], unmatched };
  }

  const perItem = Math.floor((amount / uniqueItems.length) * 100) / 100;
  const splits = uniqueItems.map((item, index) => ({
    inventory_item_id: item.id,
    item_label: `${item.item_code ?? item.id} · ${item.product_name}`,
    amount:
      index === uniqueItems.length - 1
        ? Math.round((amount - perItem * (uniqueItems.length - 1)) * 100) / 100
        : perItem,
  }));

  return { splits, unmatched };
}

export function expenseCsvRows(
  expenses: ExpenseRow[],
  allocationsByExpense: Map<string, ExpenseAllocationRow[]>,
  itemCodesById: Map<string, string>
): (string | number)[][] {
  return [
    [
      'Date',
      'Allocation',
      'Category',
      'Description',
      'Inventory item(s)',
      'Vendor',
      'Amount (NGN)',
      'Payment method',
      'Notes',
    ],
    ...expenses.map((expense) => {
      const codes = (allocationsByExpense.get(expense.id) ?? [])
        .map((allocation) => itemCodesById.get(allocation.inventory_item_id))
        .filter(Boolean)
        .join('; ');

      return [
        String(expense.expense_date).slice(0, 10),
        expenseAllocationLabel(expense.allocation_type),
        expenseCategoryLabel(expense.category),
        expense.description,
        codes,
        expense.vendor ?? '',
        asNumber(expense.amount_naira).toFixed(2),
        expense.payment_method ?? '',
        expense.notes ?? '',
      ];
    }),
  ];
}

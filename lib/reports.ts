import type { ExpenseRow } from '@/lib/expenses';
import type { TransactionProfit } from '@/lib/sales';

export type ReportGranularity = 'daily' | 'weekly' | 'monthly';

export type ReportPeriod = {
  granularity: ReportGranularity;
  anchor: string;
  offset: number;
  startDate: string;
  endDate: string;
  label: string;
  previousStartDate: string;
  previousEndDate: string;
  previousLabel: string;
};

export type ReportBucket = {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  receipts: number;
  unitsSold: number;
  revenue: number;
  paidRevenue: number;
  outstanding: number;
  costOfGoodsSold: number;
  grossProfit: number;
  grossMarginPercent: number;
  periodExpenses: number;
  netProfit: number;
  netMarginPercent: number;
};

export type ReportSummary = {
  buckets: number;
  receipts: number;
  unitsSold: number;
  revenue: number;
  paidRevenue: number;
  outstanding: number;
  costOfGoodsSold: number;
  grossProfit: number;
  grossMarginPercent: number;
  periodExpenses: number;
  netProfit: number;
  netMarginPercent: number;
};

export type ReportLineItemRow = {
  id: string;
  receipt_id: string;
  description: string;
  quantity: number;
  line_total: number;
};

export type TopReportLineItem = {
  description: string;
  quantity: number;
  revenue: number;
};

const asNumber = (value: number | string | null | undefined) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function toUtcDate(iso: string): Date {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(year || 1970, (month || 1) - 1, day || 1));
}

function isoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addDaysIso(iso: string, days: number): string {
  const date = toUtcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

export function addMonthsIso(iso: string, months: number): string {
  const date = toUtcDate(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  ).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return isoDate(date);
}

export function startOfWeekIso(iso: string): string {
  const date = toUtcDate(iso);
  return addDaysIso(iso, -((date.getUTCDay() + 6) % 7));
}

export function endOfMonthIso(iso: string): string {
  const date = toUtcDate(iso);
  return isoDate(
    new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
  );
}

const shortDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const weekdayDate = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const monthLabelFormat = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function formatDate(iso: string, withWeekday = false): string {
  return (withWeekday ? weekdayDate : shortDate).format(toUtcDate(iso));
}

export function formatMonthLabel(yearMonth: string): string {
  return monthLabelFormat.format(toUtcDate(`${yearMonth}-01`));
}

function periodRange(
  granularity: ReportGranularity,
  anchor: string,
  offset: number
): { startDate: string; endDate: string } {
  if (granularity === 'daily') {
    const day = addDaysIso(anchor, offset);
    return { startDate: day, endDate: day };
  }

  if (granularity === 'weekly') {
    const startDate = startOfWeekIso(addDaysIso(anchor, offset * 7));
    return { startDate, endDate: addDaysIso(startDate, 6) };
  }

  const base = addMonthsIso(anchor, offset);
  const startDate = `${base.slice(0, 7)}-01`;
  return { startDate, endDate: endOfMonthIso(startDate) };
}

function labelForRange(
  granularity: ReportGranularity,
  startDate: string,
  endDate: string
): string {
  if (granularity === 'daily') return formatDate(startDate, true);
  if (granularity === 'weekly') {
    return `Week of ${formatDate(startDate)} – ${formatDate(endDate)}`;
  }
  return formatMonthLabel(startDate.slice(0, 7));
}

export function resolveReportPeriod(
  granularity: ReportGranularity,
  anchor: string,
  offset = 0
): ReportPeriod {
  const normalizedAnchor = /^\d{4}-\d{2}-\d{2}$/.test(anchor)
    ? anchor.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const current = periodRange(granularity, normalizedAnchor, offset);
  const previous = periodRange(granularity, normalizedAnchor, offset - 1);

  return {
    granularity,
    anchor: normalizedAnchor,
    offset,
    startDate: current.startDate,
    endDate: current.endDate,
    label: labelForRange(granularity, current.startDate, current.endDate),
    previousStartDate: previous.startDate,
    previousEndDate: previous.endDate,
    previousLabel: labelForRange(
      granularity,
      previous.startDate,
      previous.endDate
    ),
  };
}

export function bucketKey(
  date: string,
  granularity: ReportGranularity
): string {
  const iso = date.slice(0, 10);
  if (granularity === 'daily') return iso;
  if (granularity === 'weekly') return startOfWeekIso(iso);
  return iso.slice(0, 7);
}

function bucketRange(
  key: string,
  granularity: ReportGranularity
): { startDate: string; endDate: string; label: string } {
  if (granularity === 'daily') {
    return { startDate: key, endDate: key, label: formatDate(key, true) };
  }
  if (granularity === 'weekly') {
    const endDate = addDaysIso(key, 6);
    return {
      startDate: key,
      endDate,
      label: `W/C ${formatDate(key)}`,
    };
  }
  return {
    startDate: `${key}-01`,
    endDate: endOfMonthIso(`${key}-01`),
    label: formatMonthLabel(key),
  };
}

function emptyBucket(
  key: string,
  granularity: ReportGranularity
): ReportBucket {
  const { startDate, endDate, label } = bucketRange(key, granularity);
  return {
    key,
    label,
    startDate,
    endDate,
    receipts: 0,
    unitsSold: 0,
    revenue: 0,
    paidRevenue: 0,
    outstanding: 0,
    costOfGoodsSold: 0,
    grossProfit: 0,
    grossMarginPercent: 0,
    periodExpenses: 0,
    netProfit: 0,
    netMarginPercent: 0,
  };
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function filterTransactionsByDate(
  transactions: TransactionProfit[],
  startDate: string,
  endDate: string
): TransactionProfit[] {
  return transactions.filter((transaction) => {
    const date = transaction.created_at.slice(0, 10);
    return (!startDate || date >= startDate) && (!endDate || date <= endDate);
  });
}

export function buildReportBuckets(
  transactions: TransactionProfit[],
  expenses: ExpenseRow[],
  granularity: ReportGranularity,
  startDate: string,
  endDate: string
): ReportBucket[] {
  const buckets = new Map<string, ReportBucket>();
  let cursor = bucketKey(startDate, granularity);
  const lastKey = bucketKey(endDate, granularity);

  while (cursor <= lastKey && buckets.size < 400) {
    buckets.set(cursor, emptyBucket(cursor, granularity));
    cursor =
      granularity === 'daily'
        ? addDaysIso(cursor, 1)
        : granularity === 'weekly'
          ? addDaysIso(cursor, 7)
          : `${addMonthsIso(`${cursor}-01`, 1).slice(0, 7)}`;
  }

  for (const transaction of transactions) {
    const date = transaction.created_at.slice(0, 10);
    if (date < startDate || date > endDate) continue;

    const bucket = buckets.get(bucketKey(date, granularity));
    if (!bucket) continue;

    bucket.receipts += 1;
    bucket.unitsSold += asNumber(transaction.lineQuantity);
    bucket.revenue = roundMoney(bucket.revenue + asNumber(transaction.revenue));
    bucket.paidRevenue = roundMoney(
      bucket.paidRevenue + asNumber(transaction.paidRevenue)
    );
    bucket.outstanding = roundMoney(
      bucket.outstanding + asNumber(transaction.outstanding)
    );
    bucket.costOfGoodsSold = roundMoney(
      bucket.costOfGoodsSold + asNumber(transaction.costOfGoodsSold)
    );
  }

  for (const expense of expenses) {
    if (expense.allocation_type !== 'period') continue;
    const date = String(expense.expense_date).slice(0, 10);
    if (date < startDate || date > endDate) continue;

    const bucket = buckets.get(bucketKey(date, granularity));
    if (!bucket) continue;

    bucket.periodExpenses = roundMoney(
      bucket.periodExpenses + asNumber(expense.amount_naira)
    );
  }

  return [...buckets.values()].map((bucket) => {
    bucket.grossProfit = roundMoney(bucket.revenue - bucket.costOfGoodsSold);
    bucket.grossMarginPercent =
      bucket.revenue > 0 ? (bucket.grossProfit / bucket.revenue) * 100 : 0;
    bucket.netProfit = roundMoney(bucket.grossProfit - bucket.periodExpenses);
    bucket.netMarginPercent =
      bucket.revenue > 0 ? (bucket.netProfit / bucket.revenue) * 100 : 0;
    return bucket;
  });
}

export function summarizeBuckets(buckets: ReportBucket[]): ReportSummary {
  const summary = buckets.reduce<ReportSummary>(
    (acc, bucket) => ({
      buckets: acc.buckets + 1,
      receipts: acc.receipts + bucket.receipts,
      unitsSold: acc.unitsSold + bucket.unitsSold,
      revenue: roundMoney(acc.revenue + bucket.revenue),
      paidRevenue: roundMoney(acc.paidRevenue + bucket.paidRevenue),
      outstanding: roundMoney(acc.outstanding + bucket.outstanding),
      costOfGoodsSold: roundMoney(acc.costOfGoodsSold + bucket.costOfGoodsSold),
      grossProfit: roundMoney(acc.grossProfit + bucket.grossProfit),
      grossMarginPercent: 0,
      periodExpenses: roundMoney(acc.periodExpenses + bucket.periodExpenses),
      netProfit: roundMoney(acc.netProfit + bucket.netProfit),
      netMarginPercent: 0,
    }),
    {
      buckets: 0,
      receipts: 0,
      unitsSold: 0,
      revenue: 0,
      paidRevenue: 0,
      outstanding: 0,
      costOfGoodsSold: 0,
      grossProfit: 0,
      grossMarginPercent: 0,
      periodExpenses: 0,
      netProfit: 0,
      netMarginPercent: 0,
    }
  );

  summary.grossMarginPercent =
    summary.revenue > 0 ? (summary.grossProfit / summary.revenue) * 100 : 0;
  summary.netMarginPercent =
    summary.revenue > 0 ? (summary.netProfit / summary.revenue) * 100 : 0;

  return summary;
}

export function topReportLineItems(
  lines: ReportLineItemRow[],
  transactions: TransactionProfit[],
  startDate: string,
  endDate: string,
  limit = 10
): TopReportLineItem[] {
  const eligible = new Set(
    filterTransactionsByDate(transactions, startDate, endDate).map(
      (transaction) => transaction.id
    )
  );
  const totals = new Map<string, TopReportLineItem>();

  for (const line of lines) {
    if (!eligible.has(line.receipt_id)) continue;

    const description = line.description.trim() || 'Untitled item';
    const current = totals.get(description) ?? {
      description,
      quantity: 0,
      revenue: 0,
    };
    current.quantity += asNumber(line.quantity);
    current.revenue = roundMoney(current.revenue + asNumber(line.line_total));
    totals.set(description, current);
  }

  return [...totals.values()]
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity)
    .slice(0, limit);
}

export function reportCsvRows(
  buckets: ReportBucket[],
  summary: ReportSummary
): (string | number)[][] {
  return [
    [
      'Period',
      'From',
      'To',
      'Receipts',
      'Units sold',
      'Revenue (NGN)',
      'Paid sales (NGN)',
      'Outstanding (NGN)',
      'Cost of goods sold (NGN)',
      'Gross profit (NGN)',
      'Gross margin (%)',
      'Period overhead (NGN)',
      'Net profit (NGN)',
      'Net margin (%)',
    ],
    ...buckets.map((bucket) => [
      bucket.label,
      bucket.startDate,
      bucket.endDate,
      bucket.receipts,
      bucket.unitsSold,
      bucket.revenue.toFixed(2),
      bucket.paidRevenue.toFixed(2),
      bucket.outstanding.toFixed(2),
      bucket.costOfGoodsSold.toFixed(2),
      bucket.grossProfit.toFixed(2),
      bucket.grossMarginPercent.toFixed(2),
      bucket.periodExpenses.toFixed(2),
      bucket.netProfit.toFixed(2),
      bucket.netMarginPercent.toFixed(2),
    ]),
    [],
    [
      'TOTAL',
      '',
      '',
      summary.receipts,
      summary.unitsSold,
      summary.revenue.toFixed(2),
      summary.paidRevenue.toFixed(2),
      summary.outstanding.toFixed(2),
      summary.costOfGoodsSold.toFixed(2),
      summary.grossProfit.toFixed(2),
      summary.grossMarginPercent.toFixed(2),
      summary.periodExpenses.toFixed(2),
      summary.netProfit.toFixed(2),
      summary.netMarginPercent.toFixed(2),
    ],
  ];
}

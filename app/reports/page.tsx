'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import { downloadCsv } from '@/lib/csv';
import { calculateNetProfit, type ExpenseRow } from '@/lib/expenses';
import { naira } from '@/lib/inventory';
import {
  buildReportBuckets,
  filterTransactionsByDate,
  reportCsvRows,
  resolveReportPeriod,
  summarizeBuckets,
  topReportLineItems,
  type ReportGranularity,
} from '@/lib/reports';
import {
  calculateTransactionProfits,
  type SalesCostUnit,
  type SalesReceiptLine,
  type SalesReceiptRow,
} from '@/lib/sales';

type ReportSalesLine = SalesReceiptLine & { description: string };
import { supabase } from '@/lib/supabase';
import { getSessionUser } from '@/lib/session';
import { useInventoryUser } from '@/lib/useInventoryUser';
import { useTablePagination } from '@/lib/useTablePagination';

const inputClass =
  'w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white outline-amber-400 min-w-0';

const today = () => new Date().toISOString().slice(0, 10);

const granularities: { value: ReportGranularity; label: string }[] = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function changeLabel(current: number, previous: number): string {
  const change = percentChange(current, previous);
  if (change === null) return 'No prior-period baseline';
  const sign = change > 0 ? '+' : '';
  return `${sign}${change.toFixed(1)}% vs previous period`;
}

function percent(value: number): string {
  return `${value.toFixed(1)}%`;
}

export default function ReportsPage() {
  const { loading: userLoading, canManage } = useInventoryUser();

  const [receipts, setReceipts] = useState<SalesReceiptRow[]>([]);
  const [lines, setLines] = useState<ReportSalesLine[]>([]);
  const [units, setUnits] = useState<SalesCostUnit[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expenseError, setExpenseError] = useState('');

  const [granularity, setGranularity] = useState<ReportGranularity>('monthly');
  const [anchor, setAnchor] = useState(today());
  const [offset, setOffset] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    const sessionUser = await getSessionUser();
    if (!sessionUser) return;

    setLoading(true);
    setError('');

    const [receiptResult, lineResult, unitResult, expenseResult] =
      await Promise.all([
        supabase
          .from('receipts')
          .select(
            'id, receipt_no, customer_name, total_amount, payment_status, created_at'
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('receipt_items')
          .select('id, receipt_id, description, quantity, line_total'),
        supabase
          .from('inventory_items')
          .select('id, receipt_id, total_cost_naira')
          .not('receipt_id', 'is', null),
        supabase.from('expenses').select('*'),
      ]);

    const loadError =
      receiptResult.error || lineResult.error || unitResult.error;

    if (loadError) {
      setError(loadError.message);
      setReceipts([]);
      setLines([]);
      setUnits([]);
    } else {
      setReceipts((receiptResult.data ?? []) as SalesReceiptRow[]);
      setLines((lineResult.data ?? []) as ReportSalesLine[]);
      setUnits((unitResult.data ?? []) as SalesCostUnit[]);
    }

    if (expenseResult.error) {
      setExpenses([]);
      setExpenseError(expenseResult.error.message);
    } else {
      setExpenses((expenseResult.data ?? []) as ExpenseRow[]);
      setExpenseError('');
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (canManage) void loadData();
  }, [canManage, loadData]);

  const period = useMemo(
    () => resolveReportPeriod(granularity, anchor, offset),
    [granularity, anchor, offset]
  );

  const transactions = useMemo(
    () => calculateTransactionProfits(receipts, lines, units),
    [receipts, lines, units]
  );

  const currentTransactions = useMemo(
    () =>
      filterTransactionsByDate(
        transactions,
        period.startDate,
        period.endDate
      ),
    [transactions, period.startDate, period.endDate]
  );

  const buckets = useMemo(
    () =>
      buildReportBuckets(
        currentTransactions,
        expenses,
        granularity,
        period.startDate,
        period.endDate
      ),
    [
      currentTransactions,
      expenses,
      granularity,
      period.startDate,
      period.endDate,
    ]
  );

  const totals = useMemo(() => summarizeBuckets(buckets), [buckets]);

  const previousTransactions = useMemo(
    () =>
      filterTransactionsByDate(
        transactions,
        period.previousStartDate,
        period.previousEndDate
      ),
    [transactions, period.previousStartDate, period.previousEndDate]
  );

  const previous = useMemo(
    () =>
      calculateNetProfit(
        previousTransactions,
        expenses,
        period.previousStartDate,
        period.previousEndDate
      ),
    [previousTransactions, expenses, period.previousStartDate, period.previousEndDate]
  );

  const topItems = useMemo(
    () =>
      topReportLineItems(
        lines,
        transactions,
        period.startDate,
        period.endDate
      ),
    [lines, transactions, period.startDate, period.endDate]
  );

  const pagination = useTablePagination(
    buckets,
    `${granularity}|${anchor}|${offset}`
  );

  const trendMax = Math.max(
    1,
    ...buckets.flatMap((bucket) => [
      bucket.revenue,
      Math.abs(bucket.netProfit),
    ])
  );

  const hasActivity = totals.receipts > 0 || totals.periodExpenses > 0;

  function exportCsv() {
    const rows: (string | number)[][] = [
      [`Sino Naija Gadgets — ${period.label}`],
      [`Range`, period.startDate, period.endDate],
      [],
      ...reportCsvRows(buckets, totals),
      [],
      ['Top line items', 'Quantity', 'Revenue (NGN)'],
      ...topItems.map((item) => [
        item.description,
        item.quantity,
        item.revenue.toFixed(2),
      ]),
    ];
    downloadCsv(
      `business-report-${granularity}-${period.startDate}-to-${period.endDate}.csv`,
      rows
    );
  }

  if (userLoading) {
    return (
      <main className="min-h-screen bg-stone-50">
        <AppHeader />
        <div className="max-w-7xl mx-auto p-5 md:p-8">
          <p className="text-stone-500">Loading…</p>
        </div>
      </main>
    );
  }

  if (!canManage) {
    return (
      <main className="min-h-screen bg-stone-50">
        <AppHeader />
        <div className="max-w-7xl mx-auto p-5 md:p-8">
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-6 max-w-xl">
            <h1 className="text-xl font-bold">Manager access required</h1>
            <p className="text-sm mt-2">
              Business reports are available to administrators and business
              managers.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-50">
      <AppHeader />

      <div className="max-w-7xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">Business intelligence</p>
            <h1 className="text-3xl font-extrabold mt-1">Reports</h1>
            <p className="text-sm text-stone-500 mt-2">
              Daily, weekly and monthly sales, costs, overhead and net profit.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void loadData()}
              disabled={loading}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {loading ? 'Refreshing...' : '↻ Refresh'}
            </button>
            <button
              onClick={exportCsv}
              disabled={!hasActivity}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              ↓ Export CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        {expenseError && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 mb-5 text-sm">
            Expenses could not be loaded ({expenseError}). Apply
            `supabase/migrations/0003_expense_management.sql` and check manager
            permissions; period overhead is excluded until loaded.
          </div>
        )}

        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap gap-1 bg-stone-100 p-1 rounded-xl w-fit">
                {granularities.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setGranularity(option.value);
                      setOffset(0);
                    }}
                    className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                      granularity === option.value
                        ? 'bg-stone-950 text-white'
                        : 'text-stone-600 hover:text-stone-950'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <h2 className="text-xl font-bold mt-4">{period.label}</h2>
              <p className="text-xs text-stone-500 mt-1">
                {period.startDate} to {period.endDate} · compared with{' '}
                {period.previousLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Containing date</span>
                <input
                  type="date"
                  value={anchor}
                  onChange={(e) => {
                    setAnchor(e.target.value || today());
                    setOffset(0);
                  }}
                  className={inputClass}
                />
              </label>

              <button
                type="button"
                onClick={() => setOffset((current) => current - 1)}
                className="border border-stone-300 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-stone-50"
              >
                ← Previous
              </button>
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => setOffset(0)}
                className="border border-stone-300 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50"
              >
                Current
              </button>
              <button
                type="button"
                onClick={() => setOffset((current) => current + 1)}
                className="border border-stone-300 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-stone-50"
              >
                Next →
              </button>
            </div>
          </div>
        </section>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          <Stat
            title="Revenue"
            value={naira(totals.revenue)}
            hint={changeLabel(totals.revenue, previous.gross.revenue)}
          />
          <Stat
            title="Net profit (after overhead)"
            value={naira(totals.netProfit)}
            hint={changeLabel(totals.netProfit, previous.netProfit)}
          />
          <Stat
            title="Gross profit"
            value={naira(totals.grossProfit)}
            hint={`${percent(totals.grossMarginPercent)} gross margin`}
          />
          <Stat
            title="Period overhead"
            value={naira(totals.periodExpenses)}
            hint={changeLabel(totals.periodExpenses, previous.periodExpenses)}
          />
          <Stat
            title="Paid sales / outstanding"
            value={naira(totals.paidRevenue)}
            hint={`${naira(totals.outstanding)} outstanding`}
          />
          <Stat
            title="Receipts / units sold"
            value={`${totals.receipts} / ${totals.unitsSold}`}
            hint={`Across ${totals.buckets} ${granularity} bucket(s)`}
          />
        </div>

        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-bold text-lg">Revenue &amp; net profit trend</h2>
              <p className="text-xs text-stone-500 mt-1">
                Amber = revenue · green = net profit · red = loss. Bars are
                scaled by absolute value.
              </p>
            </div>
            <span className="text-xs text-stone-400">
              {period.label}
            </span>
          </div>

          {!hasActivity ? (
            <p className="text-sm text-stone-500 py-6 text-center">
              No sales or period overhead in this period.
            </p>
          ) : (
            <div className="overflow-x-auto pb-2">
              <div
                className="flex items-end gap-2 min-w-full"
                style={{ height: 190 }}
              >
                {buckets.map((bucket) => (
                  <div
                    key={bucket.key}
                    className="flex-1 min-w-[36px] flex flex-col justify-end items-center gap-1 h-full"
                    title={`${bucket.label}: revenue ${naira(bucket.revenue)}, net profit ${naira(bucket.netProfit)}`}
                  >
                    <div className="flex items-end gap-0.5 w-full justify-center h-[140px]">
                      <div
                        className="w-1/3 rounded-t bg-amber-400"
                        style={{
                          height: `${Math.max(
                            bucket.revenue > 0 ? 3 : 0,
                            (bucket.revenue / trendMax) * 100
                          )}%`,
                        }}
                      />
                      <div
                        className={`w-1/3 rounded-t ${
                          bucket.netProfit < 0 ? 'bg-red-500' : 'bg-emerald-500'
                        }`}
                        style={{
                          height: `${Math.max(
                            bucket.netProfit !== 0 ? 3 : 0,
                            (Math.abs(bucket.netProfit) / trendMax) * 100
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-stone-500 truncate w-full text-center">
                      {granularity === 'daily'
                        ? bucket.startDate.slice(5)
                        : granularity === 'weekly'
                          ? bucket.startDate.slice(5)
                          : bucket.label.slice(0, 3)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden mb-6">
          <div className="p-5 border-b border-stone-100">
            <h2 className="font-bold text-lg">
              Profit breakdown by {granularity}
            </h2>
          </div>

          {loading ? (
            <p className="p-6 text-stone-500">Loading report...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Period</th>
                    <th className="text-right p-4">Receipts</th>
                    <th className="text-right p-4">Units</th>
                    <th className="text-right p-4">Revenue</th>
                    <th className="text-right p-4">COGS</th>
                    <th className="text-right p-4">Gross profit</th>
                    <th className="text-right p-4">Gross margin</th>
                    <th className="text-right p-4">Overhead</th>
                    <th className="text-right p-4">Net profit</th>
                    <th className="text-right p-4">Net margin</th>
                  </tr>
                </thead>

                <tbody>
                  {pagination.items.map((bucket) => (
                    <tr
                      key={bucket.key}
                      className="border-t border-stone-100 hover:bg-stone-50"
                    >
                      <td className="p-4 font-semibold whitespace-nowrap">
                        {bucket.label}
                      </td>
                      <td className="p-4 text-right">{bucket.receipts}</td>
                      <td className="p-4 text-right">{bucket.unitsSold}</td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {naira(bucket.revenue)}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {naira(bucket.costOfGoodsSold)}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {naira(bucket.grossProfit)}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {percent(bucket.grossMarginPercent)}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {naira(bucket.periodExpenses)}
                      </td>
                      <td
                        className={`p-4 text-right font-semibold whitespace-nowrap ${
                          bucket.netProfit < 0 ? 'text-red-600' : ''
                        }`}
                      >
                        {naira(bucket.netProfit)}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {percent(bucket.netMarginPercent)}
                      </td>
                    </tr>
                  ))}

                  <tr className="border-t-2 border-stone-200 bg-stone-50 font-bold">
                    <td className="p-4">TOTAL</td>
                    <td className="p-4 text-right">{totals.receipts}</td>
                    <td className="p-4 text-right">{totals.unitsSold}</td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {naira(totals.revenue)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {naira(totals.costOfGoodsSold)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {naira(totals.grossProfit)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {percent(totals.grossMarginPercent)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {naira(totals.periodExpenses)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {naira(totals.netProfit)}
                    </td>
                    <td className="p-4 text-right whitespace-nowrap">
                      {percent(totals.netMarginPercent)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <Pagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            totalPages={pagination.totalPages}
            from={pagination.from}
            to={pagination.to}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden mb-6">
          <div className="p-5 border-b border-stone-100">
            <h2 className="font-bold text-lg">Top line items</h2>
          </div>

          {topItems.length === 0 ? (
            <p className="p-6 text-stone-500">
              No receipt line items in this period.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Description</th>
                    <th className="text-right p-4">Quantity</th>
                    <th className="text-right p-4">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {topItems.map((item) => (
                    <tr
                      key={item.description}
                      className="border-t border-stone-100"
                    >
                      <td className="p-4 font-semibold">{item.description}</td>
                      <td className="p-4 text-right">{item.quantity}</td>
                      <td className="p-4 text-right whitespace-nowrap">
                        {naira(item.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="text-xs text-stone-400 mt-6">
          Cost of goods sold includes landed costs and capitalised unit repairs,
          replacements and accessories. Period overhead is matched by expense
          date, so unit costs are never deducted twice.
        </p>
      </div>
    </main>
  );
}

function Stat({
  title,
  value,
  hint,
}: {
  title: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="bg-white border border-stone-200 rounded-2xl p-5">
      <p className="text-sm text-stone-500">{title}</p>
      <p className="text-2xl font-extrabold mt-2">{value}</p>
      <p className="text-xs text-stone-400 mt-2">{hint}</p>
    </div>
  );
}

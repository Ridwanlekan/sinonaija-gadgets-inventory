'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import { supabase } from '@/lib/supabase';
import { getSessionUser } from '@/lib/session';
import { useInventoryUser } from '@/lib/useInventoryUser';
import { useTablePagination } from '@/lib/useTablePagination';
import { downloadCsv } from '@/lib/csv';
import { dateLabel, naira } from '@/lib/inventory';
import { calculateNetProfit, type ExpenseRow } from '@/lib/expenses';
import {
  calculateTransactionProfits,
  profitCsvRows,
  type SalesCostUnit,
  type SalesReceiptLine,
  type SalesReceiptRow,
  type TransactionProfit,
} from '@/lib/sales';

const inputClass =
  'w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white outline-amber-400 min-w-0';

export default function SalesProfitPage() {
  const { loading: userLoading, canManage } = useInventoryUser();

  const [receipts, setReceipts] = useState<SalesReceiptRow[]>([]);
  const [lines, setLines] = useState<SalesReceiptLine[]>([]);
  const [units, setUnits] = useState<SalesCostUnit[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expenseError, setExpenseError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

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
          .select('id, receipt_id, quantity, line_total'),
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
      setLines((lineResult.data ?? []) as SalesReceiptLine[]);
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

  const transactions = useMemo(
    () => calculateTransactionProfits(receipts, lines, units),
    [receipts, lines, units]
  );

  const filtered = useMemo(() => {
    const term = search.toLowerCase().trim();

    return transactions.filter((transaction) => {
      const matchesSearch =
        !term ||
        transaction.receipt_no.toLowerCase().includes(term) ||
        transaction.customer_name.toLowerCase().includes(term);

      const matchesStatus =
        statusFilter === 'all' ||
        transaction.payment_status === statusFilter;

      const receiptDate = transaction.created_at.slice(0, 10);
      const matchesStart = !startDate || receiptDate >= startDate;
      const matchesEnd = !endDate || receiptDate <= endDate;

      return (
        matchesSearch && matchesStatus && matchesStart && matchesEnd
      );
    });
  }, [transactions, search, statusFilter, startDate, endDate]);

  const pagination = useTablePagination(
    filtered,
    `${search}|${statusFilter}|${startDate}|${endDate}`
  );

  const impact = useMemo(
    () => calculateNetProfit(filtered, expenses, startDate, endDate),
    [filtered, expenses, startDate, endDate]
  );
  const summary = impact.gross;

  function clearFilters() {
    setSearch('');
    setStatusFilter('all');
    setStartDate('');
    setEndDate('');
  }

  function exportCsv() {
    const rows: (string | number)[][] = [
      ...profitCsvRows(filtered),
      [],
      ['Period overhead expenses (NGN)', impact.periodExpenses.toFixed(2)],
      ['Net profit after expenses (NGN)', impact.netProfit.toFixed(2)],
      ['Net margin (%)', impact.netMarginPercent.toFixed(2)],
    ];
    downloadCsv(`sales-profit-${new Date().toISOString().slice(0, 10)}.csv`, rows);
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
              Sales and profit figures are visible to administrators and
              business managers.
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
            <p className="text-sm text-stone-500">Profitability</p>
            <h1 className="text-3xl font-extrabold mt-1">
              Sales &amp; profit
            </h1>
            <p className="text-sm text-stone-500 mt-2">
              Revenue, landed cost, gross profit and net profit after expenses
              per receipt and period.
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
              disabled={filtered.length === 0}
              className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold disabled:opacity-50"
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

        {summary.uncostedTransactions > 0 && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 mb-5 text-sm">
            {summary.uncostedTransactions} receipt(s) have line items without
            linked inventory units. Their cost of goods sold is understated and
            gross profit may be overstated.
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
          <Stat
            title="Revenue"
            value={naira(summary.revenue)}
            hint={`${summary.transactions} matching receipts`}
          />
          <Stat
            title="Cost of goods sold"
            value={naira(summary.costOfGoodsSold)}
            hint="Landed cost of linked inventory units"
          />
          <Stat
            title="Gross profit (before expenses)"
            value={naira(summary.grossProfit)}
            hint="Revenue minus cost of goods sold"
          />
          <Stat
            title="Gross margin"
            value={`${summary.marginPercent.toFixed(1)}%`}
            hint="Gross profit as a share of revenue"
          />
          <Stat
            title="Period overhead"
            value={naira(impact.periodExpenses)}
            hint="Salary, rent and other overhead in this date range"
          />
          <Stat
            title="Net profit (after overhead)"
            value={naira(impact.netProfit)}
            hint={`${impact.netMarginPercent.toFixed(1)}% net margin`}
          />
          <Stat
            title="Paid sales"
            value={naira(summary.paidRevenue)}
            hint="Receipts marked as paid"
          />
          <Stat
            title="Outstanding"
            value={naira(summary.outstanding)}
            hint="Partial and unpaid receipt totals"
          />
        </div>

        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <h2 className="font-bold mb-4">Filter transactions</h2>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Receipt no. or customer"
              className={`${inputClass} lg:col-span-2`}
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={inputClass}
            >
              <option value="all">All payment statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partially paid</option>
              <option value="unpaid">Unpaid</option>
            </select>

            <button
              onClick={clearFilters}
              className="border border-stone-300 rounded-lg px-4 py-2 text-sm font-semibold hover:bg-stone-50"
            >
              Clear filters
            </button>

            <div>
              <label className="block text-xs text-stone-500 mb-1">
                From date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs text-stone-500 mb-1">
                To date
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <p className="text-xs text-stone-400 mt-4">
            Showing {filtered.length} of {transactions.length} receipts.
          </p>
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-stone-100">
            <h2 className="font-bold text-lg">Profit by transaction</h2>
          </div>

          {loading ? (
            <p className="p-6 text-stone-500">Loading sales data...</p>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-semibold text-stone-700">
                No matching receipts found.
              </p>
              <p className="text-sm text-stone-500 mt-2">
                Try changing your search or filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Receipt</th>
                    <th className="text-left p-4">Customer</th>
                    <th className="text-left p-4">Date</th>
                    <th className="text-left p-4">Status</th>
                    <th className="text-right p-4">Revenue</th>
                    <th className="text-right p-4">Cost</th>
                    <th className="text-right p-4">Gross profit</th>
                    <th className="text-right p-4">Margin</th>
                    <th className="text-center p-4">Cost coverage</th>
                  </tr>
                </thead>

                <tbody>
                  {pagination.items.map((transaction) => (
                    <ProfitRow
                      key={transaction.id}
                      transaction={transaction}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && filtered.length > 0 && (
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
          )}
        </section>

        <p className="text-xs text-stone-400 mt-6">
          Cost of goods sold includes landed costs and capitalised unit repairs,
          replacements and accessories. Net profit deducts period overhead
          expenses in the selected date range.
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

function ProfitRow({ transaction }: { transaction: TransactionProfit }) {
  const statusStyles: Record<string, string> = {
    paid: 'bg-green-100 text-green-800',
    partial: 'bg-amber-100 text-amber-800',
    unpaid: 'bg-red-100 text-red-800',
  };

  return (
    <tr className="border-t border-stone-100 hover:bg-stone-50">
      <td className="p-4 font-semibold whitespace-nowrap">
        {transaction.receipt_no}
      </td>
      <td className="p-4">{transaction.customer_name}</td>
      <td className="p-4 whitespace-nowrap">
        {dateLabel(transaction.created_at)}
      </td>
      <td className="p-4">
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${
            statusStyles[transaction.payment_status] ||
            'bg-stone-100 text-stone-700'
          }`}
        >
          {transaction.payment_status}
        </span>
      </td>
      <td className="p-4 text-right whitespace-nowrap">
        {naira(transaction.revenue)}
      </td>
      <td className="p-4 text-right whitespace-nowrap">
        {naira(transaction.costOfGoodsSold)}
      </td>
      <td
        className={`p-4 text-right font-semibold whitespace-nowrap ${
          transaction.grossProfit < 0 ? 'text-red-600' : 'text-stone-900'
        }`}
      >
        {naira(transaction.grossProfit)}
      </td>
      <td className="p-4 text-right whitespace-nowrap">
        {transaction.marginPercent.toFixed(1)}%
      </td>
      <td className="p-4 text-center whitespace-nowrap">
        {transaction.uncostedLines ? (
          <span className="rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-semibold">
            {transaction.linkedUnits}/{transaction.lineQuantity} units
          </span>
        ) : (
          <span className="text-xs text-stone-500">
            {transaction.linkedUnits}/{transaction.lineQuantity} units
          </span>
        )}
      </td>
    </tr>
  );
}

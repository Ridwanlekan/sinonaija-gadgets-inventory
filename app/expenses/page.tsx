'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import { downloadCsv } from '@/lib/csv';
import {
  buildDefaultExpenseSplits,
  defaultAllocationForCategory,
  expenseAllocationLabel,
  expenseCategoryBadgeClass,
  expenseCategoryLabel,
  expenseCsvRows,
  expenseNeedsUnitReview,
  inferExpenseCategory,
  parseExpensePaste,
  splitIdentifiers,
  summarizeExpenses,
  type ExpenseAllocationRow,
  type ExpenseRow,
  type InventoryLookupItem,
} from '@/lib/expenses';
import { naira } from '@/lib/inventory';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';
import { useTablePagination } from '@/lib/useTablePagination';

const inputClass =
  'w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white outline-amber-400 min-w-0';

const today = () => new Date().toISOString().slice(0, 10);

const emptyForm = {
  expense_date: today(),
  allocation_type: 'inventory_unit',
  category: 'repair_replacement',
  description: '',
  vendor: '',
  amount_naira: '',
  payment_method: 'Bank transfer',
  notes: '',
  identifiers: '',
};

export default function ExpensesPage() {
  const { loading: userLoading, canManage } = useInventoryUser();

  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [allocations, setAllocations] = useState<ExpenseAllocationRow[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryLookupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [allocationFilter, setAllocationFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [splits, setSplits] = useState<
    { inventory_item_id: string; item_label: string; amount: string }[]
  >([]);
  const [saving, setSaving] = useState(false);

  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteMessage, setPasteMessage] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const [expenseResult, allocationResult, inventoryResult] = await Promise.all([
      supabase
        .from('expenses')
        .select('*')
        .order('expense_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase.from('expense_allocations').select('*'),
      supabase
        .from('inventory_items')
        .select('id, item_code, product_name, serial_number, imei_1, imei_2')
        .order('item_code', { ascending: true }),
    ]);

    if (expenseResult.error) {
      setError(expenseResult.error.message);
    } else {
      setExpenses((expenseResult.data ?? []) as ExpenseRow[]);
    }
    if (allocationResult.error) {
      setError((prev) => prev || allocationResult.error.message);
    } else {
      setAllocations((allocationResult.data ?? []) as ExpenseAllocationRow[]);
    }
    if (inventoryResult.error) {
      setError((prev) => prev || inventoryResult.error.message);
    } else {
      setInventoryItems((inventoryResult.data ?? []) as InventoryLookupItem[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (!userLoading && canManage) {
      void loadData();
    }
  }, [userLoading, canManage, loadData]);

  const itemCodesById = useMemo(
    () =>
      new Map(
        inventoryItems.map((item) => [item.id, item.item_code ?? item.id])
      ),
    [inventoryItems]
  );

  const allocationsByExpense = useMemo(() => {
    const map = new Map<string, ExpenseAllocationRow[]>();
    for (const allocation of allocations) {
      const list = map.get(allocation.expense_id) ?? [];
      list.push(allocation);
      map.set(allocation.expense_id, list);
    }
    return map;
  }, [allocations]);

  const filtered = useMemo(() => {
    const term = search.toLowerCase().trim();

    return expenses.filter((expense) => {
      const codes = (allocationsByExpense.get(expense.id) ?? [])
        .map((allocation) => itemCodesById.get(allocation.inventory_item_id))
        .filter(Boolean)
        .join(' ');

      const matchesSearch =
        !term ||
        [
          expense.description,
          expense.vendor,
          expense.notes,
          codes,
          expenseCategoryLabel(expense.category),
          expenseAllocationLabel(expense.allocation_type),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term));

      const matchesAllocation =
        allocationFilter === 'all' ||
        expense.allocation_type === allocationFilter;
      const matchesCategory =
        categoryFilter === 'all' || expense.category === categoryFilter;

      const date = String(expense.expense_date).slice(0, 10);
      const matchesStart = !startDate || date >= startDate;
      const matchesEnd = !endDate || date <= endDate;

      return (
        matchesSearch &&
        matchesAllocation &&
        matchesCategory &&
        matchesStart &&
        matchesEnd
      );
    });
  }, [
    expenses,
    search,
    allocationFilter,
    categoryFilter,
    startDate,
    endDate,
    allocationsByExpense,
    itemCodesById,
  ]);

  const pagination = useTablePagination(
    filtered,
    `${search}|${allocationFilter}|${categoryFilter}|${startDate}|${endDate}`
  );

  const totals = useMemo(() => summarizeExpenses(filtered), [filtered]);

  const identifierResult = useMemo(
    () =>
      buildDefaultExpenseSplits(
        splitIdentifiers(form.identifiers),
        Number(form.amount_naira),
        inventoryItems
      ),
    [form.identifiers, form.amount_naira, inventoryItems]
  );

  const splitsSignature = `${form.identifiers}|${form.amount_naira}|${form.allocation_type}|${inventoryItems.length}`;
  const [lastSplitsSignature, setLastSplitsSignature] = useState(splitsSignature);

  useEffect(() => {
    if (lastSplitsSignature === splitsSignature) return;
    setSplits(
      identifierResult.splits.map((split) => ({
        inventory_item_id: split.inventory_item_id,
        item_label: split.item_label,
        amount: String(split.amount),
      }))
    );
    setLastSplitsSignature(splitsSignature);
  }, [identifierResult, splitsSignature, lastSplitsSignature]);

  const splitTotal = splits.reduce(
    (sum, split) => sum + (Number(split.amount) || 0),
    0
  );

  function openNew(allocationType?: string) {
    const nextForm = {
      ...emptyForm,
      expense_date: today(),
      allocation_type: allocationType ?? 'inventory_unit',
      category: allocationType === 'period' ? 'salary' : 'repair_replacement',
    };
    setEditing(null);
    setForm(nextForm);
    setSplits([]);
    setLastSplitsSignature(
      `${nextForm.identifiers}|${nextForm.amount_naira}|${nextForm.allocation_type}|${inventoryItems.length}`
    );
    setShowForm(true);
  }

  function openEdit(expense: ExpenseRow) {
    const existing = allocationsByExpense.get(expense.id) ?? [];
    const identifiers = existing
      .map((allocation) => itemCodesById.get(allocation.inventory_item_id))
      .filter(Boolean)
      .join('; ');
    const nextForm = {
      expense_date: String(expense.expense_date).slice(0, 10),
      allocation_type: expense.allocation_type,
      category: expense.category,
      description: expense.description,
      vendor: expense.vendor ?? '',
      amount_naira: String(expense.amount_naira),
      payment_method: expense.payment_method ?? '',
      notes: expense.notes ?? '',
      identifiers,
    };
    setEditing(expense);
    setForm(nextForm);
    setSplits(
      existing.map((allocation) => ({
        inventory_item_id: allocation.inventory_item_id,
        item_label: itemCodesById.get(allocation.inventory_item_id) ?? '',
        amount: String(allocation.amount_naira),
      }))
    );
    setLastSplitsSignature(
      `${identifiers}|${nextForm.amount_naira}|${nextForm.allocation_type}|${inventoryItems.length}`
    );
    setShowForm(true);
  }

  async function saveExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const amount = Number(form.amount_naira);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter an expense amount greater than zero.');
      return;
    }

    const payload = {
      expense_date: form.expense_date,
      allocation_type: form.allocation_type,
      category: form.category,
      description: form.description.trim(),
      vendor: form.vendor.trim(),
      amount_naira: amount,
      payment_method: form.payment_method.trim(),
      notes: form.notes.trim(),
    };

    const allocationPayload =
      form.allocation_type === 'inventory_unit'
        ? splits.map((split) => ({
            inventory_item_id: split.inventory_item_id,
            amount_naira: Number(split.amount),
          }))
        : [];

    if (
      form.allocation_type === 'inventory_unit' &&
      (allocationPayload.length === 0 ||
        Math.abs(splitTotal - amount) > 0.01 ||
        identifierResult.unmatched.length > 0)
    ) {
      setError(
        'Resolve all identifiers and make unit allocations sum to the expense amount.'
      );
      return;
    }

    setSaving(true);
    setError('');

    const rpc = editing ? 'update_expense' : 'record_expense';
    const params = editing
      ? { p_id: editing.id, p_expense: payload, p_allocations: allocationPayload }
      : { p_expense: payload, p_allocations: allocationPayload };

    const { error: rpcError } = await supabase.rpc(rpc, params);

    if (rpcError) {
      setError(rpcError.message);
    } else {
      setShowForm(false);
      setEditing(null);
      await loadData();
    }

    setSaving(false);
  }

  async function removeExpense(expense: ExpenseRow) {
    if (!supabase) return;

    if (
      !window.confirm(
        `Delete ${expense.description} (${naira(expense.amount_naira)})? Unit cost will be recalculated.`
      )
    ) {
      return;
    }

    const { error: deleteError } = await supabase
      .from('expenses')
      .delete()
      .eq('id', expense.id);

    if (deleteError) {
      setError(deleteError.message);
    } else {
      await loadData();
    }
  }

  function exportExpenses() {
    downloadCsv(
      `expenses-${new Date().toISOString().slice(0, 10)}.csv`,
      expenseCsvRows(filtered, allocationsByExpense, itemCodesById)
    );
  }

  const pastePreview = useMemo(() => {
    if (!pasteText.trim()) return [];
    return parseExpensePaste(pasteText).map((row) => {
      const hasUnits = row.identifiers.length > 0;
      const { splits: unitSplits, unmatched } = buildDefaultExpenseSplits(
        row.identifiers,
        row.amount_naira ?? 0,
        inventoryItems
      );
      const issues = [...row.errors];
      if (hasUnits && unmatched.length > 0) {
        issues.push(`Unmatched ID: ${unmatched.join(', ')}`);
      }
      if (hasUnits && unitSplits.length === 0 && row.amount_naira != null) {
        issues.push('No matching unit');
      }
      if (expenseNeedsUnitReview(row.description, hasUnits)) {
        issues.push('No unit identifier; attach an IMEI/Product ID before importing');
      }
      return {
        ...row,
        allocation_type: (hasUnits ? 'inventory_unit' : 'period') as
          | 'inventory_unit'
          | 'period',
        category: inferExpenseCategory(row.description, hasUnits),
        unitSplits,
        issues,
      };
    });
  }, [pasteText, inventoryItems]);

  const readyRows = pastePreview.filter((row) => row.issues.length === 0);

  async function importPastedRows() {
    if (!supabase || readyRows.length === 0) return;

    setPasteBusy(true);
    setPasteMessage('');
    let imported = 0;
    const failures: string[] = [];

    for (const row of readyRows) {
      const payload = {
        expense_date: row.expense_date,
        allocation_type: row.allocation_type,
        category: row.category,
        description: row.description.trim(),
        vendor: '',
        amount_naira: row.amount_naira,
        payment_method: '',
        notes: '',
      };
      const allocationPayload =
        row.allocation_type === 'inventory_unit'
          ? row.unitSplits.map((split) => ({
              inventory_item_id: split.inventory_item_id,
              amount_naira: split.amount,
            }))
          : [];

      const { error: rpcError } = await supabase.rpc('record_expense', {
        p_expense: payload,
        p_allocations: allocationPayload,
      });

      if (rpcError) {
        failures.push(`Row ${row.rowNumber}: ${rpcError.message}`);
      } else {
        imported += 1;
      }
    }

    await loadData();
    setPasteMessage(
      `Imported ${imported} of ${readyRows.length} row(s)${
        failures.length ? ` · ${failures.join(' | ')}` : ''
      }`
    );
    if (failures.length === 0) {
      setPasteText('');
    }
    setPasteBusy(false);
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
              Expense records are visible to administrators and business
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
            <p className="text-sm text-stone-500">Cost control</p>
            <h1 className="text-3xl font-extrabold mt-1">Expenses</h1>
            <p className="text-sm text-stone-500 mt-2">
              Unit repairs, replacements and accessories capitalise into stock
              cost; overhead reduces net profit.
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
              onClick={exportExpenses}
              disabled={filtered.length === 0}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              ↓ Export CSV
            </button>
            <button
              onClick={() => {
                setShowPaste((value) => !value);
                setPasteMessage('');
              }}
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold"
            >
              Paste from sheet
            </button>
            <button
              onClick={() => openNew()}
              className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold"
            >
              + Add expense
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-7">
          <Stat
            title="Capitalised to stock"
            value={naira(totals.capitalized)}
            hint="Added to inventory unit cost; never deducted twice"
          />
          <Stat
            title="Period overhead"
            value={naira(totals.period)}
            hint="Deducted from net profit in its date period"
          />
          <Stat
            title="Total recorded"
            value={naira(totals.total)}
            hint={`${totals.count} matching expenses`}
          />
          <Stat
            title="Repairs & accessories"
            value={naira(
              totals.byCategory.repair_replacement + totals.byCategory.accessory
            )}
            hint="Components, screens, batteries and bundled items"
          />
        </div>

        {showPaste && (
          <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="font-bold text-lg">
                Paste rows from your expense sheet
              </h2>
              <button
                type="button"
                onClick={() => setShowPaste(false)}
                className="text-sm text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-stone-500 mb-3">
              Copy columns <strong>Date, IME(s)/Product ID, Device Description,
              Amount</strong> (with or without the leading S/N column). Dates
              like 28/11/2026 are accepted. Rows with an IMEI, serial or Product
              ID are capitalised to that unit; rows with <code>-</code> are
              period overhead.
            </p>
            <textarea
              rows={6}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={
                'S/N\tDate\tIME(s)/Product ID\tDevice Description\tAmount\n1\t28/11/2026\t354839162294535; 358885582294536\tS22 screen replacement:\t125000'
              }
              className={`${inputClass} font-mono text-xs`}
            />

            {pastePreview.length > 0 && (
              <div className="overflow-x-auto mt-4">
                <table className="w-full text-xs">
                  <thead className="bg-stone-50 text-stone-500">
                    <tr>
                      <th className="text-left p-2">Date</th>
                      <th className="text-left p-2">Description</th>
                      <th className="text-left p-2">Allocation</th>
                      <th className="text-right p-2">Amount</th>
                      <th className="text-left p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pastePreview.map((row) => (
                      <tr key={row.rowNumber} className="border-t border-stone-100">
                        <td className="p-2">{row.expense_date ?? '—'}</td>
                        <td className="p-2">{row.description || '—'}</td>
                        <td className="p-2">
                          {expenseAllocationLabel(row.allocation_type)} ·{' '}
                          {expenseCategoryLabel(row.category)}
                        </td>
                        <td className="p-2 text-right">
                          {row.amount_naira != null
                            ? naira(row.amount_naira)
                            : '—'}
                        </td>
                        <td className="p-2">
                          {row.issues.length === 0 ? (
                            <span className="text-green-700 font-semibold">
                              Ready
                            </span>
                          ) : (
                            <span className="text-red-700">
                              {row.issues.join('; ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {pasteMessage && (
              <p className="text-sm text-stone-700 mt-3">{pasteMessage}</p>
            )}

            <div className="flex justify-end mt-4">
              <button
                type="button"
                disabled={pasteBusy || readyRows.length === 0}
                onClick={() => void importPastedRows()}
                className="bg-stone-950 text-white rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50"
              >
                {pasteBusy
                  ? 'Importing...'
                  : `Import ${readyRows.length} ready row(s)`}
              </button>
            </div>
          </section>
        )}

        {showForm && (
          <form
            onSubmit={saveExpense}
            className="bg-white border border-stone-200 rounded-2xl p-5 mb-6"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-bold text-lg">
                {editing ? 'Edit expense' : 'New expense'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
                className="text-sm text-stone-500 hover:text-stone-900"
              >
                Close
              </button>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Date</span>
                <input
                  type="date"
                  required
                  value={form.expense_date}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, expense_date: e.target.value }))
                  }
                  className={inputClass}
                />
              </label>

              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Cost treatment</span>
                <select
                  value={form.allocation_type}
                  onChange={(e) => {
                    const allocation_type = e.target.value;
                    setForm((f) => ({
                      ...f,
                      allocation_type,
                      category: defaultAllocationForCategory(f.category),
                    }));
                  }}
                  className={inputClass}
                >
                  <option value="inventory_unit">
                    Capitalised to inventory unit
                  </option>
                  <option value="period">Period overhead (P&amp;L)</option>
                </select>
              </label>

              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Category</span>
                <select
                  value={form.category}
                  onChange={(e) => {
                    const category = e.target.value;
                    setForm((f) => ({
                      ...f,
                      category,
                      allocation_type: defaultAllocationForCategory(category),
                    }));
                  }}
                  className={inputClass}
                >
                  {(
                    form.allocation_type === 'inventory_unit'
                      ? ['repair_replacement', 'accessory', 'unit_logistics']
                      : ['salary', 'rent', 'utilities', 'marketing', 'admin', 'other']
                  ).map((category) => (
                    <option key={category} value={category}>
                      {expenseCategoryLabel(category)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs text-stone-500 sm:col-span-2">
                <span className="block mb-1">Description</span>
                <input
                  required
                  value={form.description}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, description: e.target.value }))
                  }
                  placeholder="e.g. S22 screen replacement"
                  className={inputClass}
                />
              </label>

              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Amount (₦)</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={form.amount_naira}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, amount_naira: e.target.value }))
                  }
                  className={inputClass}
                />
              </label>

              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Vendor (optional)</span>
                <input
                  value={form.vendor}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, vendor: e.target.value }))
                  }
                  className={inputClass}
                />
              </label>

              <label className="block text-xs text-stone-500">
                <span className="block mb-1">Payment method</span>
                <input
                  value={form.payment_method}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, payment_method: e.target.value }))
                  }
                  className={inputClass}
                />
              </label>

              <label className="block text-xs text-stone-500 lg:col-span-3">
                <span className="block mb-1">Notes (optional)</span>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, notes: e.target.value }))
                  }
                  className={inputClass}
                />
              </label>

              {form.allocation_type === 'inventory_unit' && (
                <div className="sm:col-span-2 lg:col-span-3 bg-stone-50 rounded-xl p-4">
                  <label className="block text-xs text-stone-600">
                    <span className="block mb-1 font-semibold">
                      IMEI(s) / Product ID / Serial / Item code
                    </span>
                    <input
                      value={form.identifiers}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, identifiers: e.target.value }))
                      }
                      placeholder="e.g. 354839162294535; 358885582294536"
                      className={inputClass}
                    />
                  </label>

                  {identifierResult.unmatched.length > 0 && (
                    <p className="text-xs text-red-700 mt-2">
                      Unmatched identifier(s):{' '}
                      {identifierResult.unmatched.join(', ')}
                    </p>
                  )}

                  {splits.length > 0 && (
                    <div className="mt-3 space-y-2">
                      <p className="text-xs text-stone-500">
                        Allocated unit(s) — edit amounts to split across units:
                      </p>
                      {splits.map((split) => (
                        <div
                          key={split.inventory_item_id}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="text-xs font-semibold text-stone-700">
                            {split.item_label}
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={split.amount}
                            onChange={(e) =>
                              setSplits((current) =>
                                current.map((item) =>
                                  item.inventory_item_id ===
                                  split.inventory_item_id
                                    ? { ...item, amount: e.target.value }
                                    : item
                                )
                              )
                            }
                            className="border border-stone-300 rounded-lg px-2 py-1 text-xs w-32"
                          />
                        </div>
                      ))}
                      <p
                        className={`text-xs font-semibold ${
                          Math.abs(splitTotal - Number(form.amount_naira)) >
                          0.01
                            ? 'text-red-700'
                            : 'text-green-700'
                        }`}
                      >
                        Allocated {naira(splitTotal)} of{' '}
                        {naira(Number(form.amount_naira) || 0)}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
                className="border border-stone-300 rounded-lg px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="bg-stone-950 text-white rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50"
              >
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Save expense'}
              </button>
            </div>
          </form>
        )}

        <section className="bg-white border border-stone-200 rounded-2xl p-5 mb-6">
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, vendor, item code, notes..."
              className={`${inputClass} lg:col-span-2`}
            />

            <select
              value={allocationFilter}
              onChange={(e) => setAllocationFilter(e.target.value)}
              className={inputClass}
            >
              <option value="all">All cost treatments</option>
              <option value="inventory_unit">Capitalised to stock</option>
              <option value="period">Period overhead</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={inputClass}
            >
              <option value="all">All categories</option>
              {['repair_replacement', 'accessory', 'unit_logistics', 'salary', 'rent', 'utilities', 'marketing', 'admin', 'other'].map(
                (category) => (
                  <option key={category} value={category}>
                    {expenseCategoryLabel(category)}
                  </option>
                )
              )}
            </select>

            <button
              type="button"
              onClick={() => {
                setSearch('');
                setAllocationFilter('all');
                setCategoryFilter('all');
                setStartDate('');
                setEndDate('');
              }}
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
            Showing {filtered.length} of {expenses.length} expenses ·{' '}
            {naira(totals.capitalized)} capitalised ·{' '}
            {naira(totals.period)} period overhead.
          </p>
        </section>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          {loading ? (
            <p className="p-6 text-stone-500">Loading expenses...</p>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-semibold text-stone-700">
                No matching expenses found.
              </p>
              <p className="text-sm text-stone-500 mt-2">
                {expenses.length === 0
                  ? 'Add an expense or paste rows from your sheet to start tracking unit repairs and overhead.'
                  : 'Try changing your search or filters.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Date</th>
                    <th className="text-left p-4">Treatment</th>
                    <th className="text-left p-4">Description</th>
                    <th className="text-left p-4">Inventory item(s)</th>
                    <th className="text-right p-4">Amount</th>
                    <th className="text-right p-4">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {pagination.items.map((expense) => {
                    const codes = (allocationsByExpense.get(expense.id) ?? [])
                      .map(
                        (allocation) =>
                          itemCodesById.get(allocation.inventory_item_id) ?? ''
                      )
                      .filter(Boolean)
                      .join('; ');

                    return (
                      <tr
                        key={expense.id}
                        className="border-t border-stone-100 hover:bg-stone-50"
                      >
                        <td className="p-4 whitespace-nowrap">
                          {String(expense.expense_date).slice(0, 10)}
                        </td>
                        <td className="p-4">
                          <div className="text-xs font-semibold text-stone-700">
                            {expenseAllocationLabel(expense.allocation_type)}
                          </div>
                          <span
                            className={`inline-block rounded-full px-3 py-1 text-xs font-semibold mt-1 ${expenseCategoryBadgeClass(
                              expense.category
                            )}`}
                          >
                            {expenseCategoryLabel(expense.category)}
                          </span>
                        </td>
                        <td className="p-4">
                          <div className="font-semibold">
                            {expense.description}
                          </div>
                          {expense.vendor && (
                            <div className="text-xs text-stone-500 mt-1">
                              {expense.vendor}
                              {expense.payment_method
                                ? ` · ${expense.payment_method}`
                                : ''}
                            </div>
                          )}
                          {expense.notes && (
                            <div className="text-xs text-stone-400 mt-1">
                              {expense.notes}
                            </div>
                          )}
                        </td>
                        <td className="p-4 whitespace-nowrap text-xs">
                          {codes || '—'}
                        </td>
                        <td className="p-4 text-right font-semibold whitespace-nowrap">
                          {naira(expense.amount_naira)}
                        </td>
                        <td className="p-4">
                          <div className="flex flex-col items-end gap-2 whitespace-nowrap">
                            <button
                              onClick={() => openEdit(expense)}
                              className="text-xs font-bold text-amber-700 hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => void removeExpense(expense)}
                              className="text-xs text-stone-400 hover:text-red-600"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
          Costs with an IMEI, serial or Product ID increase the linked unit&apos;s
          landed cost (and reduce its gross profit). Only period overhead reduces
          net profit on Sales &amp; profit, in the matching date range.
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

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import Pagination from '@/components/Pagination';
import { dateLabel, naira } from '@/lib/inventory';
import {
  Customer,
  CustomerReceipt,
  customerSearchText,
  legacyReceiptMatchesCustomer,
  summarizeCustomerReceipts,
} from '@/lib/customers';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';
import { downloadCsv } from '@/lib/csv';
import { useTablePagination } from '@/lib/useTablePagination';

const emptyForm = {
  full_name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

export default function CustomersPage() {
  const user = useInventoryUser();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) {
      setError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const [customersResult, receiptsResult] = await Promise.all([
      supabase.from('customers').select('*').order('full_name'),
      supabase.from('receipts').select(
        'id, receipt_no, customer_id, customer_name, customer_phone, total_amount, payment_status, created_at'
      ),
    ]);

    if (customersResult.error || receiptsResult.error) {
      setError(
        customersResult.error?.message ||
          receiptsResult.error?.message ||
          'Could not load customers.'
      );
    } else {
      setCustomers((customersResult.data ?? []) as Customer[]);
      setReceipts((receiptsResult.data ?? []) as CustomerReceipt[]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const customerStats = useMemo(() => {
    const map = new Map<string, ReturnType<typeof summarizeCustomerReceipts>>();
    for (const customer of customers) {
      map.set(
        customer.id,
        summarizeCustomerReceipts(
          receipts.filter((receipt) =>
            legacyReceiptMatchesCustomer(receipt, customer)
          )
        )
      );
    }
    return map;
  }, [customers, receipts]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return customers;
    return customers.filter((customer) =>
      customerSearchText(customer).includes(term)
    );
  }, [customers, search]);

  const pagination = useTablePagination(filtered, search);

  const totals = useMemo(() => {
    const summaries = Array.from(customerStats.values());
    return {
      customers: customers.length,
      withPurchases: summaries.filter((s) => s.receipt_count > 0).length,
      lifetimeSpend: summaries.reduce((sum, s) => sum + s.lifetime_spend, 0),
    };
  }, [customers, customerStats]);

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    if (!user.userId) {
      setError('You must be signed in.');
      return;
    }
    if (!form.full_name.trim()) {
      setError('Customer name is required.');
      return;
    }

    setSaving(true);
    try {
      const { data, error: insertError } = await supabase
        .from('customers')
        .insert({
          full_name: form.full_name.trim(),
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          address: form.address.trim() || null,
          notes: form.notes.trim() || null,
          created_by: user.userId,
        })
        .select('id')
        .maybeSingle();

      if (insertError) throw new Error(insertError.message);
      if (!data) {
        throw new Error(
          'Customer was not saved. Check your role permissions and RLS policies.'
        );
      }

      setForm(emptyForm);
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-stone-50">
      <AppHeader />

      <div className="max-w-7xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">Customer directory</p>
            <h1 className="text-3xl font-extrabold mt-1">Customers</h1>
            <p className="text-sm text-stone-500 mt-2">
              Contact details and purchase history linked to receipts.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadCsv(`customers-${new Date().toISOString().slice(0, 10)}.csv`, [
                  ['Name', 'Phone', 'Email', 'Address', 'Receipts', 'Paid lifetime value (NGN)', 'Last purchase', 'Notes'],
                  ...filtered.map((c) => {
                    const s = customerStats.get(c.id);
                    return [c.full_name, c.phone ?? '', c.email ?? '', c.address ?? '', s?.receipt_count ?? 0, Number(s?.lifetime_spend || 0).toFixed(2), s?.last_purchase_at?.slice(0,10) ?? '', c.notes ?? ''];
                  }),
                ])
              }
              disabled={filtered.length === 0}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
            >
              ↓ Export CSV
            </button>
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 font-bold px-4 py-2 text-sm"
            >
              {showForm ? 'Close form' : '+ New customer'}
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-xl bg-red-50 border border-red-200 text-red-800 px-4 py-3 text-sm">
            {error}
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-4 mb-6">
          <div className="bg-white border border-stone-200 rounded-2xl p-5">
            <p className="text-xs uppercase tracking-wider text-stone-500">
              Total customers
            </p>
            <p className="text-2xl font-extrabold mt-1">{totals.customers}</p>
          </div>
          <div className="bg-white border border-stone-200 rounded-2xl p-5">
            <p className="text-xs uppercase tracking-wider text-stone-500">
              With purchases
            </p>
            <p className="text-2xl font-extrabold mt-1">
              {totals.withPurchases}
            </p>
          </div>
          <div className="bg-white border border-stone-200 rounded-2xl p-5">
            <p className="text-xs uppercase tracking-wider text-stone-500">
              Paid lifetime value
            </p>
            <p className="text-2xl font-extrabold mt-1">
              {naira(totals.lifetimeSpend)}
            </p>
          </div>
        </div>

        {showForm && (
          <form
            onSubmit={saveCustomer}
            className="bg-white border border-stone-200 rounded-2xl p-5 mb-6 space-y-4"
          >
            <h2 className="font-bold text-lg">Add customer</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="text-sm">
                <span className="block text-stone-600 mb-1">Full name *</span>
                <input
                  required
                  value={form.full_name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, full_name: e.target.value }))
                  }
                  className="input"
                  placeholder="Customer's full name"
                />
              </label>
              <label className="text-sm">
                <span className="block text-stone-600 mb-1">Phone</span>
                <input
                  value={form.phone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, phone: e.target.value }))
                  }
                  className="input"
                  placeholder="e.g. 080…"
                />
              </label>
              <label className="text-sm">
                <span className="block text-stone-600 mb-1">Email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, email: e.target.value }))
                  }
                  className="input"
                  placeholder="optional"
                />
              </label>
              <label className="text-sm">
                <span className="block text-stone-600 mb-1">Address</span>
                <input
                  value={form.address}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, address: e.target.value }))
                  }
                  className="input"
                  placeholder="optional"
                />
              </label>
            </div>
            <label className="text-sm block">
              <span className="block text-stone-600 mb-1">Notes</span>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) =>
                  setForm((f) => ({ ...f, notes: e.target.value }))
                }
                className="input"
                placeholder="Optional notes"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-stone-950 text-white font-bold px-5 py-2 text-sm disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save customer'}
            </button>
          </form>
        )}

        <div className="bg-white border border-stone-200 rounded-2xl p-5">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, email or address…"
            className="input mb-4"
          />

          {loading ? (
            <p className="text-stone-500 text-sm">Loading customers…</p>
          ) : filtered.length === 0 ? (
            <p className="text-stone-500 text-sm">
              No customers found. Add one above or link customers when creating
              receipts.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-stone-500 border-b border-stone-200">
                    <th className="py-2 pr-4">Customer</th>
                    <th className="py-2 pr-4">Phone</th>
                    <th className="py-2 pr-4">Receipts</th>
                    <th className="py-2 pr-4">Paid total</th>
                    <th className="py-2">Last purchase</th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.items.map((customer) => {
                    const stats = customerStats.get(customer.id);
                    return (
                      <tr
                        key={customer.id}
                        className="border-b border-stone-100 last:border-0"
                      >
                        <td className="py-3 pr-4">
                          <Link
                            href={`/customers/${customer.id}`}
                            className="font-bold text-amber-800 hover:underline"
                          >
                            {customer.full_name}
                          </Link>
                          {customer.email && (
                            <div className="text-xs text-stone-500">
                              {customer.email}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">{customer.phone || '—'}</td>
                        <td className="py-3 pr-4">{stats?.receipt_count ?? 0}</td>
                        <td className="py-3 pr-4">
                          {naira(stats?.lifetime_spend ?? 0)}
                        </td>
                        <td className="py-3">
                          {dateLabel(stats?.last_purchase_at ?? null)}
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
        </div>
      </div>
    </main>
  );
}

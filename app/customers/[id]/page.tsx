'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppHeader from '@/components/AppHeader';
import { dateLabel, naira } from '@/lib/inventory';
import {
  Customer,
  CustomerReceipt,
  legacyReceiptMatchesCustomer,
  summarizeCustomerReceipts,
} from '@/lib/customers';
import { supabase } from '@/lib/supabase';
import { useInventoryUser } from '@/lib/useInventoryUser';

const emptyForm = {
  full_name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

export default function CustomerDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = String(params?.id ?? '');
  const user = useInventoryUser();

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [receipts, setReceipts] = useState<CustomerReceipt[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadCustomer = useCallback(async () => {
    if (!supabase || !id) return;

    setLoading(true);
    setError('');

    const [customerResult, receiptsResult] = await Promise.all([
      supabase.from('customers').select('*').eq('id', id).maybeSingle(),
      supabase.from('receipts').select(
        'id, receipt_no, customer_id, customer_name, customer_phone, total_amount, payment_status, created_at'
      ),
    ]);

    if (customerResult.error || receiptsResult.error) {
      setError(
        customerResult.error?.message ||
          receiptsResult.error?.message ||
          'Could not load customer.'
      );
    } else if (!customerResult.data) {
      setError('Customer not found.');
    } else {
      const found = customerResult.data as Customer;
      setCustomer(found);
      setForm({
        full_name: found.full_name,
        phone: found.phone ?? '',
        email: found.email ?? '',
        address: found.address ?? '',
        notes: found.notes ?? '',
      });
      setReceipts((receiptsResult.data ?? []) as CustomerReceipt[]);
    }

    setLoading(false);
  }, [id]);

  useEffect(() => {
    loadCustomer();
  }, [loadCustomer]);

  const history = useMemo(
    () =>
      customer
        ? receipts
            .filter((receipt) => legacyReceiptMatchesCustomer(receipt, customer))
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        : [],
    [customer, receipts]
  );

  const summary = useMemo(() => summarizeCustomerReceipts(history), [history]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!supabase || !customer) return;
    if (!form.full_name.trim()) {
      setError('Customer name is required.');
      return;
    }

    setSaving(true);
    try {
      const { data, error: updateError } = await supabase
        .from('customers')
        .update({
          full_name: form.full_name.trim(),
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          address: form.address.trim() || null,
          notes: form.notes.trim() || null,
        })
        .eq('id', customer.id)
        .select('id')
        .maybeSingle();

      if (updateError) throw new Error(updateError.message);
      if (!data) {
        throw new Error(
          'No changes were saved. Check your role permissions and RLS policies.'
        );
      }

      await loadCustomer();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!supabase || !customer) return;
    if (!window.confirm(`Delete ${customer.full_name}? Receipts are kept.`)) {
      return;
    }

    setError('');
    const { data, error: deleteError } = await supabase
      .from('customers')
      .delete()
      .eq('id', customer.id)
      .select('id')
      .maybeSingle();

    if (deleteError) setError(deleteError.message);
    else if (!data) {
      setError(
        'Nothing was deleted. Check your role permissions and RLS policies.'
      );
    } else {
      router.push('/customers');
      router.refresh();
    }
  }

  return (
    <main className="min-h-screen bg-stone-50">
      <AppHeader />

      <div className="max-w-6xl mx-auto p-5 md:p-8 space-y-6">
        <div>
          <Link
            href="/customers"
            className="text-sm text-stone-500 hover:underline"
          >
            ← Back to customers
          </Link>
          <h1 className="text-3xl font-extrabold mt-2">
            {customer?.full_name ?? 'Customer'}
          </h1>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 text-red-800 px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-stone-500 text-sm">Loading customer…</p>
        ) : !customer ? null : (
          <>
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <p className="text-xs uppercase tracking-wider text-stone-500">
                  Receipts
                </p>
                <p className="text-2xl font-extrabold mt-1">
                  {summary.receipt_count}
                </p>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <p className="text-xs uppercase tracking-wider text-stone-500">
                  Paid lifetime value
                </p>
                <p className="text-2xl font-extrabold mt-1">
                  {naira(summary.lifetime_spend)}
                </p>
              </div>
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <p className="text-xs uppercase tracking-wider text-stone-500">
                  Last purchase
                </p>
                <p className="text-2xl font-extrabold mt-1">
                  {dateLabel(summary.last_purchase_at)}
                </p>
              </div>
            </div>

            {user.canManage ? (
              <form
                onSubmit={save}
                className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4"
              >
                <h2 className="font-bold text-lg">Contact details</h2>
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
                  />
                </label>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-stone-950 text-white font-bold px-5 py-2 text-sm disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save changes'}
                  </button>
                  <button
                    type="button"
                    onClick={remove}
                    className="rounded-lg border border-red-300 text-red-700 font-bold px-5 py-2 text-sm hover:bg-red-50"
                  >
                    Delete customer
                  </button>
                </div>
              </form>
            ) : (
              <div className="bg-white border border-stone-200 rounded-2xl p-5">
                <h2 className="font-bold text-lg mb-3">Contact details</h2>
                <dl className="grid sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-stone-500">Phone</dt>
                    <dd>{customer.phone || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Email</dt>
                    <dd>{customer.email || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Address</dt>
                    <dd>{customer.address || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Notes</dt>
                    <dd>{customer.notes || '—'}</dd>
                  </div>
                </dl>
              </div>
            )}

            <div className="bg-white border border-stone-200 rounded-2xl p-5">
              <h2 className="font-bold text-lg mb-4">Purchase history</h2>
              {history.length === 0 ? (
                <p className="text-sm text-stone-500">
                  No receipts for this customer yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-stone-500 border-b border-stone-200">
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4">Date</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((receipt) => (
                        <tr
                          key={receipt.id}
                          className="border-b border-stone-100 last:border-0"
                        >
                          <td className="py-3 pr-4 font-bold">
                            {receipt.receipt_no}
                          </td>
                          <td className="py-3 pr-4">
                            {dateLabel(receipt.created_at)}
                          </td>
                          <td className="py-3 pr-4">
                            {receipt.payment_status}
                          </td>
                          <td className="py-3">
                            {naira(receipt.total_amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}

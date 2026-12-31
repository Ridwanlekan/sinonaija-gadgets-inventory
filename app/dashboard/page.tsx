'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppHeader from '@/components/AppHeader';
import { supabase } from '@/lib/supabase';
import { getSessionUser } from '@/lib/session';

type Receipt = {
  id: string;
  receipt_no: string;
  customer_name: string;
  total_amount: number;
  payment_status: string;
  created_at: string;
};

const naira = (n: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(n);

export default function Dashboard() {
  const [rows, setRows] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const router = useRouter();

  useEffect(() => {
    (async () => {
      if (!supabase) {
        setError('Connect Supabase to activate the dashboard.');
        setLoading(false);
        return;
      }

      const user = await getSessionUser();

      if (!user) {
        router.replace('/login');
        return;
      }

      const { data, error: fetchError } = await supabase
        .from('receipts')
        .select(
          'id,receipt_no,customer_name,total_amount,payment_status,created_at'
        )
        .order('created_at', { ascending: false })
        .limit(8);

      if (fetchError) setError(fetchError.message);
      else setRows(data ?? []);

      setLoading(false);
    })();
  }, [router]);

  const paid = rows
    .filter((r) => r.payment_status === 'paid')
    .reduce((s, r) => s + Number(r.total_amount), 0);

  return (
    <main className="min-h-screen">
      <AppHeader />

      <div className="max-w-6xl mx-auto p-5 md:p-8">
        <div className="flex flex-wrap justify-between items-end gap-4 mb-7">
          <div>
            <p className="text-sm text-stone-500">Business overview</p>
            <h1 className="text-3xl font-extrabold mt-1">Dashboard</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/inventory"
              className="border border-stone-300 bg-white rounded-xl px-4 py-3 text-sm font-semibold"
            >
              Open inventory
            </Link>
            <Link
              href="/receipts/new"
              className="bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl px-5 py-3 font-bold"
            >
              + Create receipt
            </Link>
          </div>
        </div>

        {error && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4 mb-5 text-sm">
            {error}
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-4 mb-8">
          <Stat
            title="Receipts shown"
            value={String(rows.length)}
            hint="Latest 8 transactions"
          />
          <Stat
            title="Paid value (shown)"
            value={naira(paid)}
            hint="Based on latest 8 receipts"
          />
          <Stat
            title="Registration"
            value="RC 9175946"
            hint="Sino Naija Gadgets"
          />
        </div>

        <section className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
          <div className="p-5 flex justify-between items-center">
            <h2 className="font-bold text-lg">Recent receipts</h2>
            <Link
              href="/receipts/new"
              className="text-sm text-amber-700 font-bold"
            >
              New receipt →
            </Link>
          </div>

          {loading ? (
            <p className="p-5 text-stone-500">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="p-5 text-stone-500">
              No receipts yet. Create your first receipt to get started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500">
                  <tr>
                    <th className="text-left p-4">Receipt</th>
                    <th className="text-left p-4">Customer</th>
                    <th className="text-left p-4">Date</th>
                    <th className="text-right p-4">Amount</th>
                    <th className="text-left p-4">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-stone-100">
                      <td className="p-4 font-semibold">{r.receipt_no}</td>
                      <td className="p-4">{r.customer_name}</td>
                      <td className="p-4">
                        {new Date(r.created_at).toLocaleDateString('en-GB')}
                      </td>
                      <td className="p-4 text-right">
                        {naira(Number(r.total_amount))}
                      </td>
                      <td className="p-4">
                        <span className="rounded-full bg-stone-100 px-3 py-1 text-xs capitalize">
                          {r.payment_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="text-xs text-stone-400 mt-6">
          This dashboard currently shows the latest eight receipts, not
          lifetime totals.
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

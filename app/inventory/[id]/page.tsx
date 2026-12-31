'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import AppHeader from '@/components/AppHeader';
import InventoryForm from '@/components/InventoryForm';

export default function EditInventoryPage() {
  const params = useParams();
  const id = String(params?.id ?? '');

  return (
    <main className="min-h-screen">
      <AppHeader />

      <div className="max-w-4xl mx-auto p-5 md:p-8">
        <Link
          href="/inventory"
          className="text-sm text-stone-500 inline-block mb-5"
        >
          ← Back to inventory
        </Link>

        <h1 className="text-3xl font-extrabold">Edit stock</h1>
        <p className="text-stone-500 mt-2 mb-7">
          Update this unit&apos;s details, pricing or status.
        </p>

        {id ? (
          <InventoryForm itemId={id} />
        ) : (
          <p className="text-red-600 text-sm">Invalid inventory item.</p>
        )}
      </div>
    </main>
  );
}

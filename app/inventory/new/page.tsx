'use client';

import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import InventoryForm from '@/components/InventoryForm';

export default function NewInventoryPage() {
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

        <h1 className="text-3xl font-extrabold">Add stock</h1>
        <p className="text-stone-500 mt-2 mb-7">
          Add a single unit or create multiple unit records in one bulk entry.
          Item codes are generated automatically.
        </p>

        <InventoryForm />
      </div>
    </main>
  );
}

'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const links = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/receipts/history', label: 'Receipts' },
  { href: '/inventory', label: 'Inventory' },
  { href: '/inventory/catalogue', label: 'Catalogue' },
];

export default function AppHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState('');

  useEffect(() => {
    supabase?.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '');
    });
  }, []);

  async function logout() {
    await supabase?.auth.signOut();
    router.push('/login');
  }

  return (
    <header className="bg-stone-950 text-white px-4 sm:px-6 py-4">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5">
          <Link href="/dashboard">
            <div className="text-xs uppercase tracking-[.2em] text-amber-400">
              Sino Naija Gadgets
            </div>
            <div className="font-bold text-lg">Sales workspace</div>
          </Link>

          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {links.map((link) => {
              const active =
                link.href === '/inventory'
                  ? pathname === '/inventory'
                  : pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`rounded-lg px-3 py-2 ${
                    active
                      ? 'bg-stone-800 text-amber-400 font-semibold'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden lg:block text-xs text-stone-400">
            {email}
          </span>
          <button
            onClick={logout}
            className="text-sm border border-stone-600 rounded-lg px-3 py-2"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}

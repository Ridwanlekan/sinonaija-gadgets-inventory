'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from './supabase';
import { getSessionUser, signOut } from './session';

export function useInventoryUser() {
  const router = useRouter();
  const [user, setUser] = useState({
    loading: true,
    userId: '',
    email: '',
    role: '',
    fullName: '',
    canManage: false,
  });

  useEffect(() => {
    (async () => {
      if (!supabase) {
        setUser((u) => ({ ...u, loading: false }));
        return;
      }

      const authUser = await getSessionUser();

      if (!authUser) {
        router.replace('/login');
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('role, full_name')
        .eq('id', authUser.id)
        .single();

      const role = profile?.role ?? 'sales';

      setUser({
        loading: false,
        userId: authUser.id,
        email: authUser.email ?? '',
        role,
        fullName: profile?.full_name || authUser.email || '',
        canManage: role === 'admin' || role === 'business_manager',
      });
    })();
  }, [router]);

  async function logout() {
    await signOut();
    router.push('/login');
  }

  return { ...user, logout };
}

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from './supabase';

export function useInventoryUser() {
  const router = useRouter();
  const [user, setUser] = useState({
    loading: true,
    userId: '',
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

      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();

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
        role,
        fullName: profile?.full_name || authUser.email || '',
        canManage: role === 'admin' || role === 'business_manager',
      });
    })();
  }, [router]);

  return user;
}

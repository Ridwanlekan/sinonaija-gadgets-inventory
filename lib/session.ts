'use client';

import { supabase } from './supabase';

export async function getSessionUser() {
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function signOut() {
  await supabase?.auth.signOut();
}

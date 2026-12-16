/// <reference types="vite/client" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env;

export const db: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: false, detectSessionInUrl: false }
      })
    : null;

export function requireDb(): SupabaseClient {
  if (!db) {
    throw new Error('Configure both Supabase variables (VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY) and reload.');
  }
  return db;
}

export async function run<T = any>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

export function logout(): void {
  if (!db) {
    window.location.reload();
    return;
  }
  db.auth.signOut({ scope: 'local' }).finally(() => window.location.reload());
}

/// <reference types="vite/client" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = typeof import.meta.env.VITE_SUPABASE_URL === 'string' ? import.meta.env.VITE_SUPABASE_URL.trim() : '';
const rawKey =
  typeof import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY === 'string'
    ? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
    : '';
const configuredAppUrl = typeof import.meta.env.VITE_APP_URL === 'string' ? import.meta.env.VITE_APP_URL.trim() : '';

export const PASSWORD_RESET_REDIRECT_URL =
  (configuredAppUrl || 'https://duty-manager-ward-208.vercel.app').replace(/\/+$/, '') + '/';

function initSupabaseClient(): { client: SupabaseClient | null; configError: string } {
  if (!rawUrl || !rawKey) {
    return { client: null, configError: '' };
  }
  if (!/^https?:\/\//i.test(rawUrl)) {
    return {
      client: null,
      configError: 'VITE_SUPABASE_URL must start with https:// (for example https://your-project.supabase.co).'
    };
  }
  try {
    const client = createClient(rawUrl, rawKey, {
      auth: { persistSession: false, detectSessionInUrl: false, flowType: 'implicit' }
    });
    return { client, configError: '' };
  } catch (err: any) {
    return {
      client: null,
      configError: err?.message || 'Supabase client configuration is invalid.'
    };
  }
}

const initialized = initSupabaseClient();
export const db: SupabaseClient | null = initialized.client;
export const dbConfigError: string = initialized.configError;

export function requireDb(): SupabaseClient {
  if (!db) {
    throw new Error(
      dbConfigError ||
        'Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Settings → Secrets (AI Studio) or Environment Variables (Vercel) and reload.'
    );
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

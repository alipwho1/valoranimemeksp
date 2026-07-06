import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const globalForSupabase = globalThis as unknown as {
  supabase: SupabaseClient | undefined;
  supabaseAdmin: SupabaseClient | undefined;
}

declare global {
  interface Window {
    supabaseClient: any;
  }
}

// PENTING: jangan panggil createClient() di top-level module.
// Kalau dipanggil saat module di-import, dan env var belum ke-set di Vercel,
// createClient() akan langsung throw "supabaseUrl is required" —
// dan karena Next.js meng-import module ini saat build (static generation),
// error itu akan menggagalkan SELURUH build/deploy, bukan cuma request yang butuh Supabase.
// Solusi: buat client hanya saat benar-benar dipakai (lazy), lewat Proxy,
// supaya import-nya sendiri tidak pernah gagal.

function getSupabaseUrl() {
  return process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
}
function getSupabaseAnonKey() {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
}
function getSupabaseServiceKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
}

function createBrowserOrServerClient(): SupabaseClient {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();

  if (!url || !anonKey) {
    throw new Error(
      'Supabase belum terkonfigurasi: NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY belum diset. ' +
      'Tambahkan environment variables ini di Vercel Project Settings > Environment Variables, lalu redeploy.'
    );
  }

  if (typeof window !== 'undefined') {
    // Di browser, simpan di objek window agar tidak re-create saat hot reload
    if (!window.supabaseClient) {
      window.supabaseClient = createClient(url, anonKey, { auth: { persistSession: true } });
    }
    return window.supabaseClient as SupabaseClient;
  }

  if (!globalForSupabase.supabase) {
    globalForSupabase.supabase = createClient(url, anonKey, { auth: { persistSession: true } });
  }
  return globalForSupabase.supabase;
}

function createAdminClient(): SupabaseClient {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();
  const serviceKey = getSupabaseServiceKey();

  if (!url || (!serviceKey && !anonKey)) {
    throw new Error(
      'Supabase admin belum terkonfigurasi: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY belum diset. ' +
      'Tambahkan environment variables ini di Vercel Project Settings > Environment Variables, lalu redeploy.'
    );
  }

  if (!globalForSupabase.supabaseAdmin) {
    globalForSupabase.supabaseAdmin = createClient(
      url,
      serviceKey || anonKey, // fallback ke anon jika service key belum diset
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        }
      }
    );
  }
  return globalForSupabase.supabaseAdmin;
}

function makeLazyClientProxy(factory: () => SupabaseClient): SupabaseClient {
  let cached: SupabaseClient | null = null;
  return new Proxy({} as SupabaseClient, {
    get(_target, prop, receiver) {
      if (!cached) {
        cached = factory();
      }
      const value = Reflect.get(cached as object, prop, receiver);
      return typeof value === 'function' ? value.bind(cached) : value;
    },
  });
}

// Client biasa untuk read (publik). Client asli baru dibuat saat pertama kali dipakai.
export const supabase: SupabaseClient = makeLazyClientProxy(createBrowserOrServerClient);

// Admin client untuk write (bypass RLS) — hanya dipakai di server-side API.
// Diakses via Proxy juga supaya import di client-side tidak error;
// kalau benar-benar dipanggil di browser, akan throw dengan pesan jelas.
export const supabaseAdmin: SupabaseClient = makeLazyClientProxy(() => {
  if (typeof window !== 'undefined') {
    throw new Error('supabaseAdmin tidak boleh dipakai di client-side (browser).');
  }
  return createAdminClient();
});

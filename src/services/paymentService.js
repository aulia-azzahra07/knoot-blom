import { supabase } from '../lib/supabase';

const CONFIGURED_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function getApiBaseCandidates() {
  if (CONFIGURED_API_BASE) {
    return [CONFIGURED_API_BASE];
  }
  const candidates = [''];
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      candidates.push('http://localhost:5000');
    }
  }
  return candidates;
}

export async function fetchApiJson(path, options = {}) {
  const candidates = getApiBaseCandidates();
  let lastError = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const url = `${candidates[i]}${path}`;
    try {
      const response = await fetch(url, options);
      const text = await response.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch (_) {
        data = { message: text || 'Respons server tidak valid.' };
      }

      // Jika endpoint tidak ditemukan (mis. Vite dev tanpa backend di port 5000), coba kandidat berikutnya
      if ((response.status === 404 || response.status === 502 || response.status === 504) && i < candidates.length - 1) {
        lastError = new Error(data.message || `Server backend tidak merespons (${response.status}).`);
        continue;
      }

      if (!response.ok || data.success === false) {
        const apiError = new Error(data.message || `Permintaan gagal (${response.status}).`);
        apiError.status = response.status;
        throw apiError;
      }

      return data;
    } catch (err) {
      lastError = err;
      const isNetworkErr =
        err?.name === 'TypeError' ||
        String(err?.message || '').toLowerCase().includes('fetch') ||
        String(err?.message || '').toLowerCase().includes('network');
      if (isNetworkErr && i < candidates.length - 1) {
        continue;
      }
      if (i === candidates.length - 1) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Server pembayaran QRIS tidak dapat dihubungi.');
}

/**
 * Membuat transaksi QRIS baru melalui backend (/api/create-qris-transaction -> Midtrans Core API).
 */
export async function createQrisTransaction(payload) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new Error('Kamu harus login terlebih dahulu untuk membayar dengan QRIS.');
  }

  return fetchApiJson('/api/create-qris-transaction', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  });
}

/**
 * Mengecek status pembayaran QRIS ke Midtrans secara real-time & menyinkronkan ke Supabase.
 */
export async function checkQrisPaymentStatus(orderNumber) {
  if (!orderNumber) {
    throw new Error('Nomor pesanan wajib disertakan.');
  }
  return fetchApiJson(`/api/check-qris-status?orderNumber=${encodeURIComponent(orderNumber)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
}

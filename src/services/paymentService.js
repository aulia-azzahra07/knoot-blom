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

const FALLBACK_CHANNELS = [
  {
    id: 'qris',
    label: 'QRIS Instan',
    shortLabel: 'QRIS',
    orderMethodLabel: 'QRIS',
    category: 'qris',
    badge: 'Instan & Otomatis',
    description: 'Scan kode QR via GoPay, OVO, DANA, ShopeePay, LinkAja, atau Mobile Banking (BCA, BRI, Mandiri, BNI).',
    paymentType: 'qris',
    accentColor: '#E63985'
  },
  {
    id: 'gopay',
    label: 'GoPay',
    shortLabel: 'GoPay',
    orderMethodLabel: 'GoPay (Midtrans)',
    category: 'ewallet',
    badge: 'Instan',
    description: 'Bayar dengan saldo GoPay melalui QR Code atau tautan aplikasi Gojek/GoPay.',
    paymentType: 'gopay',
    accentColor: '#00AED6'
  },
  {
    id: 'shopeepay',
    label: 'ShopeePay',
    shortLabel: 'ShopeePay',
    orderMethodLabel: 'ShopeePay (Midtrans)',
    category: 'ewallet',
    badge: 'Instan',
    description: 'Lanjutkan konfirmasi pembayaran langsung di aplikasi Shopee / ShopeePay.',
    paymentType: 'shopeepay',
    accentColor: '#EE4D2D'
  }
];

export const MIDTRANS_FALLBACK_DATA = {
  provider: 'midtrans',
  isSandbox: true,
  channels: FALLBACK_CHANNELS,
  groups: [
    {
      id: 'qris',
      title: 'QRIS Instan',
      subtitle: '1 kode QR untuk semua e-wallet & m-banking',
      channels: FALLBACK_CHANNELS.filter((ch) => ch.category === 'qris')
    },
    {
      id: 'ewallet',
      title: 'E-Wallet Langsung',
      subtitle: 'Hubungkan langsung ke aplikasi GoPay atau ShopeePay',
      channels: FALLBACK_CHANNELS.filter((ch) => ch.category === 'ewallet')
    }
  ]
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isTransientNetworkError = (err) => {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.name === 'TypeError' ||
    msg.includes('fetch') ||
    msg.includes('network') ||
    msg.includes('err_network_changed') ||
    msg.includes('failed')
  );
};

export async function fetchApiJson(path, options = {}) {
  const candidates = getApiBaseCandidates();
  const method = String(options?.method || 'GET').toUpperCase();
  const maxRetriesPerCandidate = method === 'GET' ? 2 : 0;
  let lastError = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const url = `${candidates[i]}${path}`;

    for (let attempt = 0; attempt <= maxRetriesPerCandidate; attempt += 1) {
      try {
        const response = await fetch(url, options);
        const text = await response.text();
        let data = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch (_) {
          data = { message: text || 'Respons server tidak valid.' };
        }

        if ((response.status === 502 || response.status === 503 || response.status === 504) && attempt < maxRetriesPerCandidate) {
          lastError = new Error(data.message || `Server backend tidak merespons (${response.status}).`);
          await sleep(450 * (attempt + 1));
          continue;
        }

        if ((response.status === 404 || response.status === 502 || response.status === 504) && i < candidates.length - 1) {
          lastError = new Error(data.message || `Server backend tidak merespons (${response.status}).`);
          break;
        }

        if (!response.ok || data.success === false) {
          const apiError = new Error(data.message || `Permintaan gagal (${response.status}).`);
          apiError.status = response.status;
          throw apiError;
        }

        return data;
      } catch (err) {
        lastError = err;
        const transient = isTransientNetworkError(err) && !err?.status;

        if (transient && attempt < maxRetriesPerCandidate) {
          await sleep(450 * (attempt + 1));
          continue;
        }
        if (transient && i < candidates.length - 1) {
          break;
        }
        if (i === candidates.length - 1) {
          throw err;
        }
      }
    }
  }

  throw lastError || new Error('Server pembayaran Midtrans tidak dapat dihubungi.');
}

/**
 * Mengambil daftar opsi metode pembayaran langsung dari konfigurasi Midtrans backend (/api/midtrans-methods).
 */
export async function fetchMidtransPaymentMethods() {
  return fetchApiJson('/api/midtrans-methods', {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  });
}

/**
 * Membuat transaksi Midtrans sesuai channel yang dipilih (QRIS, VA Bank, E-Wallet, atau Gerai Retail).
 */
export async function createMidtransTransaction(payload) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  if (!token) {
    throw new Error('Kamu harus login terlebih dahulu untuk melakukan pembayaran via Midtrans.');
  }

  const callbackUrl = typeof window !== 'undefined' ? window.location.origin : '';

  return fetchApiJson('/api/create-midtrans-transaction', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      ...(payload || {}),
      callbackUrl
    })
  });
}

/**
 * Alias kompatibilitas untuk transaksi QRIS Midtrans.
 */
export async function createQrisTransaction(payload) {
  return createMidtransTransaction({
    channelId: 'qris',
    ...(payload || {})
  });
}

/**
 * Mengecek status pembayaran ke Midtrans secara real-time & menyinkronkan ke Supabase.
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

/**
 * Menentukan apakah pesanan memakai pembayaran online Midtrans (bukan COD manual lama).
 */
export function isMidtransOrder(orderOrMethod, maybeOrder = null) {
  const order = typeof orderOrMethod === 'object' && orderOrMethod !== null ? orderOrMethod : maybeOrder;
  const method =
    typeof orderOrMethod === 'string'
      ? orderOrMethod
      : (order?.paymentMethod || order?.payment_method || '');

  const payRec =
    (Array.isArray(order?.payments) && order.payments[0]) ||
    (Array.isArray(order?.raw?.payments) && order.raw.payments[0]) ||
    null;

  if (payRec?.provider === 'midtrans') return true;
  const upper = String(method || '').trim().toUpperCase();
  if (!upper) return false;
  return !upper.startsWith('COD');
}

/**
 * Mengurai instruksi pembayaran Midtrans tersimpan dari kolom payments.qr_string / payments.qr_url.
 */
export function extractPaymentModalData(order) {
  if (!order) return null;
  const payRec =
    (Array.isArray(order.payments) && order.payments[0]) ||
    (Array.isArray(order.raw?.payments) && order.raw.payments[0]) ||
    null;

  if (!payRec) return null;

  let parsed = null;
  if (typeof payRec.qr_string === 'string' && payRec.qr_string.trim().startsWith('{')) {
    try {
      const obj = JSON.parse(payRec.qr_string);
      if (obj && obj.kind === 'midtrans_instruction') {
        parsed = obj;
      }
    } catch (_) {
      parsed = null;
    }
  }

  if (parsed) {
    return {
      orderId: order.dbId || order.id,
      orderNumber: order.id,
      total: order.total,
      channelId: parsed.channelId || payRec.payment_type || 'qris',
      channelLabel: parsed.channelLabel || order.paymentMethod || 'Midtrans',
      category: parsed.category || 'qris',
      paymentType: parsed.paymentType || payRec.payment_type || 'qris',
      bank: parsed.bank || null,
      vaNumber: parsed.vaNumber || null,
      billerCode: parsed.billerCode || null,
      billKey: parsed.billKey || null,
      paymentCode: parsed.paymentCode || null,
      qrString: parsed.qrString || null,
      qrUrl: parsed.qrUrl || payRec.qr_url || null,
      qrDirectUrl: parsed.qrDirectUrl || null,
      deeplinkUrl: parsed.deeplinkUrl || null,
      simulatorUrl: parsed.simulatorUrl || 'https://simulator.sandbox.midtrans.com/',
      simulatorLabel: parsed.simulatorLabel || 'Midtrans Payment Simulator',
      expiryTime: parsed.expiryTime || payRec.expiry_time || null,
      isSandbox: parsed.isSandbox !== undefined ? Boolean(parsed.isSandbox) : String(payRec.qr_url || '').includes('sandbox')
    };
  }

  if (payRec.qr_string || payRec.qr_url) {
    return {
      orderId: order.dbId || order.id,
      orderNumber: order.id,
      total: order.total,
      channelId: payRec.payment_type || 'qris',
      channelLabel: order.paymentMethod || 'QRIS Instan',
      category: 'qris',
      paymentType: payRec.payment_type || 'qris',
      qrString: payRec.qr_string || null,
      qrUrl: payRec.qr_url || null,
      simulatorUrl: 'https://simulator.sandbox.midtrans.com/qris/index',
      simulatorLabel: 'Midtrans QRIS Simulator',
      expiryTime: payRec.expiry_time || null,
      isSandbox: String(payRec.qr_url || '').includes('sandbox')
    };
  }

  return null;
}

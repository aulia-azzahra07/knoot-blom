import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const signatureKey = (process.env.MIDTRANS_SIGNATURE_KEY || '').trim();
  const clientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const isProdEnv = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').trim().toLowerCase() === 'true';
  const isProduction = isProdEnv && !serverKey.startsWith('SB-');

  if (!serverKey) {
    throw new Error('MIDTRANS_SERVER_KEY belum diatur di environment server.');
  }

  const baseUrl = isProduction
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';

  return { serverKey, signatureKey, clientKey, isProduction, baseUrl };
}

export function getSupabaseAdmin() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  if (!url || !serviceKey) {
    const missing = [];
    if (!url) missing.push('SUPABASE_URL');
    if (!serviceKey) missing.push('SUPABASE_SECRET_KEY');
    throw new Error(
      `Konfigurasi Supabase backend belum lengkap (${missing.join(' & ')} wajib diisi di Environment Variables Vercel / server/.env).`
    );
  }

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export function getMidtransAuthHeader(serverKey) {
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

export function mapMidtransStatus(transactionStatus, fraudStatus = 'accept') {
  const status = String(transactionStatus || '').toLowerCase();
  const fraud = String(fraudStatus || '').toLowerCase();

  if (status === 'settlement') return 'dibayar';
  if (status === 'capture') return fraud === 'challenge' ? 'belum_dibayar' : 'dibayar';
  if (status === 'expire') return 'kadaluarsa';
  if (status === 'cancel' || status === 'deny' || status === 'failure') return 'gagal';
  return 'belum_dibayar';
}

export function verifyMidtransSignature({ order_id, status_code, gross_amount, signature_key }, keys) {
  const candidateKeys = (Array.isArray(keys) ? keys : [keys])
    .map((k) => String(k || '').trim())
    .filter(Boolean);

  if (!order_id || !status_code || !gross_amount || !signature_key || candidateKeys.length === 0) {
    return false;
  }

  const normalizedIncoming = String(signature_key).toLowerCase();
  return candidateKeys.some((key) => {
    const raw = `${order_id}${status_code}${gross_amount}${key}`;
    const expected = crypto.createHash('sha512').update(raw).digest('hex');
    return expected === normalizedIncoming;
  });
}

export async function insertPaymentRecordSafe(supabase, payload) {
  const { error } = await supabase.from('payments').insert(payload);
  if (!error) return;

  // Fallback jika kolom opsional (qr_string, qr_url, expiry_time, updated_at) belum ditambahkan via migrasi SQL
  const msg = String(error.message || '').toLowerCase();
  if (msg.includes('column') || error.code === '42703' || error.code === 'PGRST204') {
    const basicPayload = {
      order_id: payload.order_id,
      provider: payload.provider,
      transaction_id: payload.transaction_id,
      payment_type: payload.payment_type,
      transaction_status: payload.transaction_status,
      gross_amount: payload.gross_amount
    };
    const { error: fallbackErr } = await supabase.from('payments').insert(basicPayload);
    if (fallbackErr) {
      console.warn('[Midtrans] Gagal insert payments fallback:', fallbackErr.message);
    }
    return;
  }
  console.warn('[Midtrans] Gagal insert payments:', error.message);
}

export async function syncMidtransTransactionToDb(supabase, midtransData) {
  const orderNumber = midtransData?.order_id;
  if (!orderNumber) return null;

  const isUuid = UUID_REGEX.test(String(orderNumber));
  const { data: orderRow, error: findErr } = await supabase
    .from('orders')
    .select('id, order_number, order_status, payment_status, payment_method, total')
    .eq(isUuid ? 'id' : 'order_number', orderNumber)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!orderRow) return null;

  const txStatus = String(midtransData.transaction_status || 'pending').toLowerCase();
  const nextPaymentStatus = mapMidtransStatus(txStatus, midtransData.fraud_status);

  // Update orders.payment_status jika ada perubahan
  if (orderRow.payment_status !== nextPaymentStatus) {
    await supabase
      .from('orders')
      .update({
        payment_status: nextPaymentStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', orderRow.id);

    if (nextPaymentStatus === 'dibayar') {
      try {
        await supabase.from('order_status_history').insert({
          order_id: orderRow.id,
          status: orderRow.order_status || 'Dirajut',
          keterangan: `Pembayaran ${orderRow.payment_method || 'Midtrans'} sebesar Rp ${Number(orderRow.total || 0).toLocaleString('id-ID')} telah berhasil diverifikasi otomatis via Midtrans.`,
          created_at: new Date().toISOString()
        });
      } catch (histErr) {
        console.warn('[Midtrans] Gagal insert history lunas Midtrans:', histErr.message);
      }
    }
  }

  // Update payments.transaction_status
  const paymentUpdate = {
    transaction_status: txStatus,
    ...(midtransData.transaction_id ? { transaction_id: midtransData.transaction_id } : {}),
    ...(nextPaymentStatus === 'dibayar' ? { paid_at: new Date().toISOString() } : {}),
    updated_at: new Date().toISOString()
  };

  const { error: payUpdErr } = await supabase
    .from('payments')
    .update(paymentUpdate)
    .eq('order_id', orderRow.id);

  if (payUpdErr && (String(payUpdErr.message || '').includes('column') || payUpdErr.code === '42703')) {
    await supabase
      .from('payments')
      .update({
        transaction_status: txStatus,
        ...(midtransData.transaction_id ? { transaction_id: midtransData.transaction_id } : {})
      })
      .eq('order_id', orderRow.id);
  }

  return {
    orderId: orderRow.id,
    orderNumber: orderRow.order_number,
    transactionStatus: txStatus,
    paymentStatus: nextPaymentStatus,
    paid: nextPaymentStatus === 'dibayar'
  };
}

export async function verifyAuthenticatedUser(req, supabase) {
  const authHeader = req.headers?.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  return user;
}

export function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

export { UUID_REGEX };

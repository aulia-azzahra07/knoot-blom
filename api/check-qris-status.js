import {
  getMidtransConfig,
  getMidtransAuthHeader,
  getSupabaseAdmin,
  setCorsHeaders,
  syncMidtransTransactionToDb
} from './_midtrans.js';

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const orderNumber = String(req.query?.orderNumber || req.query?.orderId || '').trim();
    if (!orderNumber) {
      return res.status(400).json({ success: false, message: 'Nomor pesanan wajib disertakan.' });
    }

    const { serverKey, baseUrl } = getMidtransConfig();
    const supabase = getSupabaseAdmin();

    const statusRes = await fetch(
      `${baseUrl}/v2/${encodeURIComponent(orderNumber)}/status`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: getMidtransAuthHeader(serverKey)
        }
      }
    );

    const midtransData = await statusRes.json();

    if (!statusRes.ok && midtransData.status_code !== '404') {
      return res.status(502).json({
        success: false,
        message: midtransData.status_message || 'Gagal memeriksa status transaksi ke Midtrans.'
      });
    }

    if (midtransData.status_code === '404') {
      return res.status(200).json({
        success: true,
        orderNumber,
        transactionStatus: 'pending',
        paymentStatus: 'belum_dibayar',
        paid: false,
        message: 'Transaksi QRIS masih menunggu pembayaran.'
      });
    }

    const synced = await syncMidtransTransactionToDb(supabase, midtransData);

    return res.status(200).json({
      success: true,
      orderNumber: synced?.orderNumber || orderNumber,
      orderId: synced?.orderId || null,
      transactionStatus: synced?.transactionStatus || midtransData.transaction_status || 'pending',
      paymentStatus: synced?.paymentStatus || 'belum_dibayar',
      paid: Boolean(synced?.paid),
      settlementTime: midtransData.settlement_time || null
    });
  } catch (error) {
    console.error('[API /api/check-qris-status] Error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Gagal memeriksa status pembayaran QRIS.'
    });
  }
}

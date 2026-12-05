import {
  getMidtransConfig,
  getSupabaseAdmin,
  setCorsHeaders,
  syncMidtransTransactionToDb,
  verifyMidtransSignature
} from './_midtrans.js';

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { serverKey, signatureKey } = getMidtransConfig();
    const supabase = getSupabaseAdmin();
    const notification = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

    const isValid = verifyMidtransSignature(notification, [signatureKey, serverKey]);
    if (!isValid) {
      console.warn('[Midtrans Webhook] Signature tidak valid untuk order:', notification?.order_id);
      return res.status(403).json({
        success: false,
        message: 'Invalid Midtrans signature'
      });
    }

    const synced = await syncMidtransTransactionToDb(supabase, notification);

    return res.status(200).json({
      success: true,
      received: true,
      orderNumber: synced?.orderNumber || notification.order_id,
      paymentStatus: synced?.paymentStatus || 'belum_dibayar'
    });
  } catch (error) {
    console.error('[API /api/midtrans-webhook] Error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Webhook processing error'
    });
  }
}

import { getMidtransConfig, setCorsHeaders } from './_midtrans.js';
import { resolveEnabledMidtransChannels } from './_midtrans_channels.js';

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { isProduction } = getMidtransConfig();
    const { channels, groups } = resolveEnabledMidtransChannels();

    return res.status(200).json({
      success: true,
      provider: 'midtrans',
      isProduction,
      isSandbox: !isProduction,
      channels,
      groups
    });
  } catch (error) {
    console.error('[API /api/midtrans-methods] Error:', error);
    return res.status(500).json({
      success: false,
      message: error?.message || 'Gagal memuat metode pembayaran Midtrans.'
    });
  }
}


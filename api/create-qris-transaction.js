import createMidtransHandler from './create-midtrans-transaction.js';

export default async function handler(req, res) {
  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    req.body = { channelId: 'qris', ...body };
  }
  return createMidtransHandler(req, res);
}

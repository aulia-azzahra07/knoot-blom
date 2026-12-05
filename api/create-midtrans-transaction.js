import {
  UUID_REGEX,
  getMidtransConfig,
  getMidtransAuthHeader,
  getSupabaseAdmin,
  insertPaymentRecordSafe,
  setCorsHeaders,
  verifyAuthenticatedUser
} from './_midtrans.js';
import {
  buildMidtransChargePayload,
  encodePaymentInstructionForStorage,
  extractMidtransInstruction,
  findMidtransChannelById
} from './_midtrans_channels.js';

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { serverKey, isProduction, baseUrl } = getMidtransConfig();

    const authUser = await verifyAuthenticatedUser(req, supabase);
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const {
      channelId,
      paymentMethod,
      customerName,
      phone,
      address,
      cartItems,
      notes,
      userId,
      user_id,
      callbackUrl
    } = body;

    const effectiveUserId = authUser?.id || userId || user_id || null;
    if (!effectiveUserId) {
      return res.status(401).json({
        success: false,
        message: 'Silakan login terlebih dahulu untuk melakukan pembayaran.'
      });
    }

    const requestedChannel = channelId || paymentMethod || 'qris';
    const channel = findMidtransChannelById(requestedChannel);
    if (!channel) {
      return res.status(400).json({
        success: false,
        message: `Metode pembayaran Midtrans "${requestedChannel}" tidak dikenali.`
      });
    }

    const effectiveName = String(customerName || '').trim();
    const effectivePhone = String(phone || '').trim();
    const effectiveAddress = String(address || '').trim();

    if (!effectiveName || !effectivePhone || !effectiveAddress) {
      return res.status(400).json({
        success: false,
        message: 'Nama penerima, nomor WhatsApp, dan alamat pengiriman wajib diisi.'
      });
    }

    if (!Array.isArray(cartItems) || cartItems.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Keranjang belanja masih kosong.'
      });
    }

    // Verifikasi harga produk non-custom langsung dari tabel `products` di Supabase
    const validProductIds = [
      ...new Set(
        cartItems
          .filter((item) => !item.isCustom)
          .map((item) => item.id || item.productId)
          .filter((id) => typeof id === 'string' && UUID_REGEX.test(id))
      )
    ];

    let dbProductsById = {};
    if (validProductIds.length > 0) {
      const { data: dbProducts, error: dbProdErr } = await supabase
        .from('products')
        .select('id, name, price, is_active')
        .in('id', validProductIds);

      if (dbProdErr) throw dbProdErr;
      if (Array.isArray(dbProducts)) {
        dbProductsById = Object.fromEntries(dbProducts.map((p) => [p.id, p]));
      }
    }

    const verifiedItems = cartItems.map((item) => {
      const rawId = item.id || item.productId;
      const dbProd = !item.isCustom && typeof rawId === 'string' ? dbProductsById[rawId] : null;
      if (!item.isCustom && typeof rawId === 'string' && UUID_REGEX.test(rawId) && !dbProd) {
        throw new Error(`Produk "${item.name || rawId}" tidak ditemukan di database.`);
      }
      if (dbProd && dbProd.is_active === false) {
        throw new Error(`Produk "${dbProd.name}" sedang tidak aktif.`);
      }
      const price = Math.round(dbProd ? Number(dbProd.price) : (Number(item.price) || 0));
      const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
      const colorName =
        typeof item.selectedColor === 'object'
          ? item.selectedColor?.name || ''
          : (item.selectedColor || '');
      return {
        rawId,
        isCustom: Boolean(item.isCustom),
        name: dbProd ? dbProd.name : (item.name || item.productName || 'Produk Rajut Knot & Bloom'),
        selectedColor: colorName,
        price,
        quantity,
        subtotal: price * quantity
      };
    });

    const verifiedSubtotal = verifiedItems.reduce((sum, item) => sum + item.subtotal, 0);
    const verifiedShipping = verifiedSubtotal >= 50000 ? 0 : 5000;
    const verifiedTotal = verifiedSubtotal + verifiedShipping;

    if (!Number.isFinite(verifiedTotal) || verifiedTotal <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Total pembayaran tidak valid.'
      });
    }

    const suffix = String(Math.floor(10 + Math.random() * 89));
    const orderNumber = `KB-${Date.now().toString().slice(-6)}${suffix}`;

    const midtransItems = verifiedItems.map((item, idx) => ({
      id: item.isCustom ? `CUSTOM-${idx + 1}` : String(item.rawId || `ITEM-${idx + 1}`).slice(0, 50),
      price: item.price,
      quantity: item.quantity,
      name: `${item.name}${item.selectedColor ? ` (${item.selectedColor})` : ''}`.slice(0, 50)
    }));

    if (verifiedShipping > 0) {
      midtransItems.push({
        id: 'SHIPPING-PLG',
        price: verifiedShipping,
        quantity: 1,
        name: 'Ongkir Pengantaran Palembang'
      });
    }

    const chargePayload = buildMidtransChargePayload(channel, {
      orderNumber,
      total: verifiedTotal,
      customerName: effectiveName,
      phone: effectivePhone,
      email: authUser?.email,
      midtransItems,
      callbackUrl
    });

    const midtransRes = await fetch(`${baseUrl}/v2/charge`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: getMidtransAuthHeader(serverKey)
      },
      body: JSON.stringify(chargePayload)
    });

    const chargeData = await midtransRes.json();

    if (!midtransRes.ok || (chargeData.status_code !== '201' && chargeData.status_code !== '200')) {
      console.error(`[Midtrans Charge Error: ${channel.id}]`, chargeData);
      const midtransMsg =
        chargeData.status_message ||
        (Array.isArray(chargeData.validation_messages) ? chargeData.validation_messages.join(', ') : '') ||
        `Midtrans gagal membuat pembayaran ${channel.label}.`;
      return res.status(502).json({
        success: false,
        message: `Midtrans Error (${channel.label}): ${midtransMsg}`,
        midtransCode: chargeData.status_code
      });
    }

    const instruction = extractMidtransInstruction(channel, chargeData, { isProduction });

    // Simpan pesanan ke Supabase `orders`
    const fullAddress = notes ? `${effectiveAddress} (Catatan: ${notes})` : effectiveAddress;
    const { data: orderData, error: orderError } = await supabase
      .from('orders')
      .insert({
        order_number: orderNumber,
        customer_name: effectiveName,
        phone: effectivePhone,
        address: fullAddress,
        subtotal: verifiedSubtotal,
        shipping_cost: verifiedShipping,
        total: verifiedTotal,
        payment_method: channel.orderMethodLabel,
        payment_status: 'belum_dibayar',
        order_status: 'Dirajut',
        user_id: effectiveUserId
      })
      .select()
      .single();

    if (orderError) throw orderError;

    // Simpan rincian ke `order_items`
    const orderItemsPayload = verifiedItems.map((item) => ({
      order_id: orderData.id,
      product_id: !item.isCustom && typeof item.rawId === 'string' && UUID_REGEX.test(item.rawId)
        ? item.rawId
        : null,
      product_name: `${item.name}${item.selectedColor ? ` - ${item.selectedColor}` : ''}`,
      price: item.price,
      quantity: item.quantity,
      subtotal: item.subtotal
    }));

    const { error: itemsError } = await supabase.from('order_items').insert(orderItemsPayload);
    if (itemsError) {
      console.error('[Midtrans Checkout] Gagal insert order_items:', itemsError.message);
    }

    // Catat riwayat awal ke `order_status_history`
    try {
      await supabase.from('order_status_history').insert({
        order_id: orderData.id,
        status: 'Dirajut',
        keterangan: `Pesanan dibuat dengan metode ${channel.label} (Midtrans). Menunggu pembayaran selesai.`,
        created_at: new Date().toISOString()
      });
    } catch (histErr) {
      console.warn('[Midtrans Checkout] Gagal catat order_status_history:', histErr.message);
    }

    const storedQrString = encodePaymentInstructionForStorage(instruction);
    await insertPaymentRecordSafe(supabase, {
      order_id: orderData.id,
      provider: 'midtrans',
      transaction_id: chargeData.transaction_id || `MID-${Date.now()}`,
      payment_type: channel.id,
      transaction_status: chargeData.transaction_status || 'pending',
      gross_amount: verifiedTotal,
      qr_string: storedQrString,
      qr_url: instruction.qrUrl || instruction.deeplinkUrl || null,
      expiry_time: instruction.expiryTime
    });

    return res.status(200).json({
      success: true,
      provider: 'midtrans',
      isQris: channel.id === 'qris',
      isSandbox: !isProduction,
      orderId: orderData.id,
      orderNumber,
      transactionId: chargeData.transaction_id || null,
      subtotal: verifiedSubtotal,
      shippingCost: verifiedShipping,
      total: verifiedTotal,
      status: 'Dirajut',
      paymentMethod: channel.orderMethodLabel,
      paymentStatus: 'belum_dibayar',
      storedPaymentString: storedQrString,
      ...instruction,
      message: `Pembayaran ${channel.label} berhasil dibuat! Silakan selesaikan pembayaran sesuai instruksi.`
    });
  } catch (error) {
    console.error('[API /api/create-midtrans-transaction] Error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Gagal membuat transaksi pembayaran Midtrans.'
    });
  }
}


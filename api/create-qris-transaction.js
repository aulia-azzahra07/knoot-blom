import {
  UUID_REGEX,
  getMidtransConfig,
  getMidtransAuthHeader,
  getSupabaseAdmin,
  insertPaymentRecordSafe,
  setCorsHeaders,
  verifyAuthenticatedUser
} from './_midtrans.js';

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
      customerName,
      phone,
      address,
      cartItems,
      notes,
      userId,
      user_id
    } = body;

    const effectiveUserId = authUser?.id || userId || user_id || null;
    if (!effectiveUserId) {
      return res.status(401).json({
        success: false,
        message: 'Silakan login terlebih dahulu untuk melakukan pembayaran QRIS.'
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

    // Susun item_details untuk Midtrans (jumlah totalnya HARUS sama persis dengan gross_amount)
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

    // 1. Panggil Midtrans Core API untuk generate QRIS GoTo
    const chargePayload = {
      payment_type: 'qris',
      transaction_details: {
        order_id: orderNumber,
        gross_amount: verifiedTotal
      },
      qris: {
        acquirer: 'gopay'
      },
      customer_details: {
        first_name: effectiveName.slice(0, 50),
        phone: effectivePhone.slice(0, 20),
        ...(authUser?.email ? { email: authUser.email } : {})
      },
      item_details: midtransItems,
      custom_expiry: {
        expiry_duration: 15,
        unit: 'minute'
      }
    };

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
      console.error('[Midtrans QRIS Charge Error]', chargeData);
      const midtransMsg =
        chargeData.status_message ||
        (Array.isArray(chargeData.validation_messages) ? chargeData.validation_messages.join(', ') : '') ||
        'Midtrans gagal membuat QR Code QRIS.';
      return res.status(502).json({
        success: false,
        message: `Midtrans QRIS Error: ${midtransMsg}`,
        midtransCode: chargeData.status_code
      });
    }

    const actions = Array.isArray(chargeData.actions) ? chargeData.actions : [];
    const qrAction =
      actions.find((a) => a.name === 'generate-qr-code-v2') ||
      actions.find((a) => a.name === 'generate-qr-code') ||
      null;
    const qrUrl = qrAction?.url || null;
    const qrString = chargeData.qr_string || null;
    const expiryTime = chargeData.expiry_time || new Date(Date.now() + 15 * 60 * 1000).toISOString();

    // 2. Simpan pesanan ke Supabase `orders`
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
        payment_method: 'QRIS',
        payment_status: 'belum_dibayar',
        order_status: 'Dirajut',
        user_id: effectiveUserId
      })
      .select()
      .single();

    if (orderError) throw orderError;

    // 3. Simpan rincian ke `order_items`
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
      console.error('[QRIS Checkout] Gagal insert order_items:', itemsError.message);
    }

    // 4. Catat riwayat awal ke `order_status_history`
    try {
      await supabase.from('order_status_history').insert({
        order_id: orderData.id,
        status: 'Dirajut',
        keterangan: 'Pesanan dibuat dengan metode QRIS Midtrans. Menunggu pembayaran QRIS selesai.',
        created_at: new Date().toISOString()
      });
    } catch (histErr) {
      console.warn('[QRIS Checkout] Gagal catat order_status_history:', histErr.message);
    }

    // 5. Simpan transaksi QRIS ke `payments`
    await insertPaymentRecordSafe(supabase, {
      order_id: orderData.id,
      provider: 'midtrans',
      transaction_id: chargeData.transaction_id || `QRIS-${Date.now()}`,
      payment_type: 'qris',
      transaction_status: chargeData.transaction_status || 'pending',
      gross_amount: verifiedTotal,
      qr_string: qrString,
      qr_url: qrUrl,
      expiry_time: expiryTime
    });

    return res.status(200).json({
      success: true,
      isQris: true,
      isSandbox: !isProduction,
      orderId: orderData.id,
      orderNumber,
      transactionId: chargeData.transaction_id || null,
      qrString,
      qrUrl,
      expiryTime,
      subtotal: verifiedSubtotal,
      shippingCost: verifiedShipping,
      total: verifiedTotal,
      status: 'Dirajut',
      paymentMethod: 'QRIS',
      paymentStatus: 'belum_dibayar',
      message: 'QR Code QRIS berhasil dibuat! Silakan scan untuk menyelesaikan pembayaran.'
    });
  } catch (error) {
    console.error('[API /api/create-qris-transaction] Error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Gagal membuat transaksi QRIS Midtrans.'
    });
  }
}

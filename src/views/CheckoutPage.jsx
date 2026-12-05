import React, { useState, useEffect } from 'react';
import {
  CreditCard,
  Truck,
  CheckCircle2,
  ShieldCheck,
  ShoppingBag,
  ArrowLeft,
  Check,
  Sparkles,
  Banknote,
  Info,
  AlertCircle,
  QrCode
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { createCashOrderDirectly, getLocalExpressApiBase } from '../services/orderService';
import { createQrisTransaction } from '../services/paymentService';
import { fetchProductsByIds } from '../services/productService';
import { getSafeProductImage, handleProductImageError } from '../utils/productImage';
import { supabase } from '../lib/supabase';
import OrderTrackingStepper from '../components/OrderTrackingStepper';
import QrisPaymentModal from '../components/QrisPaymentModal';

export default function CheckoutPage({
  cartItems,
  products = [],
  onBackToCart,
  onOrderSuccess,
  onRefreshOrders = null,
  showToast,
  currentUser
}) {
  const [fullName, setFullName] = useState(() => currentUser?.name || '');
  const [phone, setPhone] = useState(() => currentUser?.phone || '');
  const [address, setAddress] = useState(() => currentUser?.address || '');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [orderNotes, setOrderNotes] = useState('');

  // Otomatis sinkronkan data akun terdaftar (nama, no. HP, alamat) jika field masih kosong
  useEffect(() => {
    let active = true;

    const fillFromAccount = async () => {
      let accName = currentUser?.name || '';
      let accPhone = currentUser?.phone || '';
      let accAddress = currentUser?.address || '';

      if (!accName || !accPhone || !accAddress) {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.user_metadata) {
            accName = accName || user.user_metadata.full_name || '';
            accPhone = accPhone || user.user_metadata.phone || '';
            accAddress = accAddress || user.user_metadata.address || '';
          }
        } catch (_) {}
      }

      if (!active) return;
      if (accName) setFullName((prev) => prev || accName);
      if (accPhone) setPhone((prev) => prev || accPhone);
      if (accAddress) setAddress((prev) => prev || accAddress);
    };

    fillFromAccount();
    return () => {
      active = false;
    };
  }, [currentUser?.id, currentUser?.name, currentUser?.phone, currentUser?.address]);

  // Shipping & Payment selection
  const [shippingMethod, setShippingMethod] = useState('palembang-flat');
  const [paymentMethod, setPaymentMethod] = useState('QRIS'); // 'QRIS' | 'COD'
  const [isProcessing, setIsProcessing] = useState(false);

  // Success Modal (COD) & QRIS Modal
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [isQrisModalOpen, setIsQrisModalOpen] = useState(false);
  const [qrisModalData, setQrisModalData] = useState(null);

  // Pastikan setiap item non-custom memakai harga & gambar terbaru dari tabel `products` Supabase
  const resolvedCartItems = cartItems.map((item) => {
    if (item.isCustom) return item;
    const dbProd = products.find((p) => p.id === item.id || (item.slug && p.slug === item.slug));
    if (!dbProd) return item;
    return {
      ...item,
      name: dbProd.name || item.name,
      price: Number(dbProd.price) || Number(item.price) || 0,
      image: item.image && item.image.startsWith('http') ? item.image : (dbProd.image || item.image)
    };
  });

  const subtotal = resolvedCartItems.reduce(
    (acc, item) => acc + Number(item.price) * Number(item.quantity),
    0
  );

  // Aturan Ongkir Baru: Minimal pembelian Rp 50.000 Gratis Ongkir, se-Palembang flat Rp 5.000
  const isFreeShipping = subtotal >= 50000;
  const shippingCost = isFreeShipping ? 0 : 5000;
  const total = subtotal + shippingCost;

  const formatRupiah = (val) => 'Rp ' + Number(val).toLocaleString('id-ID');

  const handlePlaceOrder = async (e) => {
    e.preventDefault();

    // ── Validasi form ────────────────────────────────────────────────────────
    if (!fullName.trim() || !phone.trim() || !address.trim()) {
      showToast('Mohon lengkapi nama, nomor HP, dan alamat terlebih dahulu.');
      return;
    }
    if (resolvedCartItems.length === 0) {
      showToast('Keranjang belanja masih kosong.');
      return;
    }

    // ── Cek login via Supabase Auth (bukan dari prop/localStorage) ────────────
    const { data: { user: authUser }, error: authCheckError } = await supabase.auth.getUser();
    if (authCheckError || !authUser) {
      showToast('Kamu harus login terlebih dahulu untuk membuat pesanan.');
      // Arahkan ke halaman login jika ada handler-nya
      if (onBackToCart) onBackToCart();
      return;
    }

    try {
      setIsProcessing(true);

      // ── Verifikasi harga terbaru langsung dari tabel `products` di Supabase ──
      const dbProductsMap = await fetchProductsByIds(
        resolvedCartItems
          .filter((item) => !item.isCustom)
          .map((item) => item.id || item.productId)
      );

      const verifiedCartItems = resolvedCartItems.map((item) => {
        if (item.isCustom) return item;
        const dbProd = dbProductsMap[item.id || item.productId];
        if (!dbProd) return item;
        return {
          ...item,
          name: dbProd.name || item.name,
          price: Number(dbProd.price),
          image: item.image && item.image.startsWith('http') ? item.image : (dbProd.image || item.image)
        };
      });

      const verifiedSubtotal = verifiedCartItems.reduce(
        (acc, item) => acc + Number(item.price) * Number(item.quantity),
        0
      );
      const verifiedShippingCost = verifiedSubtotal >= 50000 ? 0 : 5000;
      const verifiedTotal = verifiedSubtotal + verifiedShippingCost;

      const provinceAndPostal = [province.trim(), postalCode.trim()].filter(Boolean).join(' ');
      const formattedAddress = [address.trim(), city.trim(), provinceAndPostal]
        .filter(Boolean)
        .join(', ');

      // ── CABANG 1: PEMBAYARAN QRIS (MIDTRANS GOTO) ────────────────────────
      if (paymentMethod === 'QRIS') {
        const qrisRes = await createQrisTransaction({
          customerName: fullName.trim(),
          phone: phone.trim(),
          address: formattedAddress,
          subtotal: verifiedSubtotal,
          shippingCost: verifiedShippingCost,
          total: verifiedTotal,
          notes: orderNotes.trim(),
          userId: authUser.id,
          cartItems: verifiedCartItems.map((item) => ({
            id: item.id,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            isCustom: Boolean(item.isCustom),
            selectedColor: item.selectedColor?.name || item.selectedColor || null,
          })),
        });

        const qrisOrder = {
          id: qrisRes.orderNumber,
          orderId: qrisRes.orderId,
          dbId: qrisRes.orderId,
          date: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }),
          items: verifiedCartItems.map((item) => ({ ...item })),
          subtotal: qrisRes.subtotal ?? verifiedSubtotal,
          shippingCost: qrisRes.shippingCost ?? verifiedShippingCost,
          total: qrisRes.total ?? verifiedTotal,
          paymentMethod: 'QRIS',
          paymentStatus: 'belum_dibayar',
          orderStatus: 'Dirajut',
          status: 'Dirajut',
          payments: [
            {
              provider: 'midtrans',
              transaction_id: qrisRes.transactionId,
              payment_type: 'qris',
              transaction_status: 'pending',
              gross_amount: qrisRes.total ?? verifiedTotal,
              qr_string: qrisRes.qrString,
              qr_url: qrisRes.qrUrl,
              expiry_time: qrisRes.expiryTime,
            },
          ],
          customer: {
            name: fullName.trim(),
            phone: phone.trim(),
            address: formattedAddress,
            notes: orderNotes.trim()
          }
        };

        try {
          localStorage.setItem('kb_last_order', JSON.stringify({
            orderNumber: qrisRes.orderNumber,
            orderId: qrisRes.orderId,
            paymentMethod: 'QRIS',
            total: qrisOrder.total,
            customerName: fullName.trim(),
          }));
        } catch (_) {}

        if (onOrderSuccess) onOrderSuccess(qrisOrder);
        setQrisModalData({
          orderId: qrisRes.orderId,
          orderNumber: qrisRes.orderNumber,
          qrString: qrisRes.qrString,
          qrUrl: qrisRes.qrUrl,
          expiryTime: qrisRes.expiryTime,
          total: qrisOrder.total,
          isSandbox: Boolean(qrisRes.isSandbox),
        });
        setIsQrisModalOpen(true);
        return;
      }

      // ── CABANG 2: PEMBAYARAN TUNAI (COD) ─────────────────────────────────
      let result = null;
      const localApiBase = getLocalExpressApiBase();

      // ── Coba Backend Express API (khusus localhost / VITE_API_BASE_URL) ─
      if (localApiBase) {
        try {
          const response = await fetch(`${localApiBase}/api/create-transaction`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: fullName.trim(),
              phone: phone.trim(),
              address: formattedAddress,
              subtotal: verifiedSubtotal,
              shippingCost: verifiedShippingCost,
              total: verifiedTotal,
              notes: orderNotes.trim(),
              userId: authUser.id,
              cartItems: verifiedCartItems.map((item) => ({
                id: item.id,
                name: item.name,
                price: item.price,
                quantity: item.quantity,
                selectedColor: item.selectedColor?.name || item.selectedColor || null,
              })),
            }),
          });

          const json = await response.json();
          if (response.ok && json.success) {
            result = json;
            console.log('[Checkout] ✅ Pesanan via backend berhasil:', json.orderNumber);
          } else {
            // Backend aktif tapi return error — tampilkan dan BERHENTI
            console.error('[Checkout] Backend error:', json);
            const serverErr = new Error(json.message || 'Gagal membuat pesanan melalui server.');
            serverErr.isServerError = true;
            throw serverErr;
          }
        } catch (backendErr) {
          if (backendErr?.isServerError) {
            throw backendErr;
          }
          // Server offline / network error -> fallback ke Supabase langsung
          console.warn('[Checkout] Backend offline, beralih ke Supabase langsung...');
        }
      }

      // ── Fallback: Supabase SDK langsung (jika backend offline) ───────────
      if (!result) {
        result = await createCashOrderDirectly({
          customerName: fullName.trim(),
          phone: phone.trim(),
          address: formattedAddress,
          subtotal: verifiedSubtotal,
          shippingCost: verifiedShippingCost,
          total: verifiedTotal,
          notes: orderNotes.trim(),
          cartItems: verifiedCartItems,
        });
        console.log('[Checkout] ✅ Pesanan via Supabase langsung berhasil:', result.orderNumber);
      }

      // ── Pastikan result valid — JANGAN tampilkan sukses kalau gagal ───────
      if (!result || !result.success || !result.orderId) {
        throw new Error('Respons tidak valid dari server. Pesanan mungkin tidak tersimpan.');
      }

      const finalSubtotal = result.subtotal ?? verifiedSubtotal;
      const finalShippingCost = result.shippingCost ?? verifiedShippingCost;
      const finalTotal = result.total ?? verifiedTotal;

      // ── Buat objek order untuk UI ─────────────────────────────────────────
      const newOrder = {
        id: result.orderNumber || `KB-${Date.now().toString().slice(-6)}`,
        orderId: result.orderId,
        dbId: result.orderId,
        date: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }),
        items: verifiedCartItems.map((item) => ({ ...item })),
        subtotal: finalSubtotal,
        shippingCost: finalShippingCost,
        total: finalTotal,
        paymentMethod: 'COD',
        paymentStatus: 'belum_dibayar',
        orderStatus: 'Dirajut',
        status: 'Dirajut',
        customer: {
          name: fullName.trim(),
          phone: phone.trim(),
          address: formattedAddress,
          notes: orderNotes.trim()
        }
      };

      try {
        localStorage.setItem('kb_last_order', JSON.stringify({
          orderNumber: result.orderNumber,
          orderId: result.orderId,
          paymentMethod: 'COD',
          total: finalTotal,
          customerName: fullName.trim(),
        }));
      } catch (_) {}

      // Konfeti! Hanya tampil kalau benar-benar sukses
      try { confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } }); } catch (_) {}

      if (onOrderSuccess) onOrderSuccess(newOrder);
      setCompletedOrder(newOrder);
      setIsSuccessModalOpen(true);

    } catch (error) {
      console.error('[Checkout] ❌ Error:', error);
      // Tampilkan pesan error asli ke user — tidak diam-diam
      const userMessage = error.message || 'Terjadi kesalahan saat membuat pesanan. Silakan coba lagi.';
      showToast(`❌ ${userMessage}`);
    } finally {
      setIsProcessing(false);
    }
  };
  const copyToClipboard = (text, label) => {
    navigator.clipboard.writeText(text);
    showToast(`${label} berhasil disalin!`);
  };

  return (
    <div className="checkout-page-view container fade-in">
      <div className="checkout-header-bar">
        <button className="back-btn" onClick={onBackToCart}>
          <ArrowLeft size={18} />
          <span>Kembali ke Keranjang</span>
        </button>
        <h1 className="checkout-main-title">
          Formulir Pemesanan & Checkout
        </h1>
      </div>

      <div className="checkout-grid-layout">
        {/* Left Column: Delivery & Payment Forms */}
        <div className="checkout-left-col">
          <form id="checkout-form" onSubmit={handlePlaceOrder} autoComplete="off">
            {/* 1. Data Penerima */}
            <div className="checkout-card">
              <div className="card-header-iconic">
                <div className="icon-circle">1</div>
                <h3>Informasi Penerima & Alamat Pengiriman</h3>
              </div>

              {(currentUser?.name || currentUser?.phone || currentUser?.address) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: '#FFF5FA',
                    border: '1px solid #FFD6E8',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    marginBottom: '14px',
                    fontSize: '0.82rem',
                    color: '#9D174D'
                  }}
                >
                  <Info size={16} color="#E63985" style={{ flexShrink: 0 }} />
                  <span>
                    Data penerima otomatis diambil dari profil akun yang kamu daftarkan. Kamu bisa langsung lanjut pesan atau mengubahnya jika alamat pengiriman berbeda.
                  </span>
                </div>
              )}

              <div className="form-fields-grid">
                <div className="form-field full-width">
                  <label>Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Masukkan nama lengkap penerima"
                    autoComplete="off"
                  />
                </div>

                <div className="form-field full-width">
                  <label>Nomor Telepon / WhatsApp *</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Contoh: 0812xxxxxxx"
                    autoComplete="off"
                  />
                </div>

                <div className="form-field full-width">
                  <label>Alamat Lengkap *</label>
                  <textarea
                    rows={2}
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Nama jalan, nomor rumah, RT/RW, kelurahan"
                    autoComplete="off"
                  />
                </div>

                <div className="form-field half-width">
                  <label>Provinsi</label>
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                  >
                    <option value="">-- Pilih Provinsi --</option>
                    <option value="Sumatera Selatan">Sumatera Selatan</option>
                    <option value="DKI Jakarta">DKI Jakarta</option>
                    <option value="Jawa Barat">Jawa Barat</option>
                    <option value="Jawa Timur">Jawa Timur</option>
                    <option value="Jawa Tengah">Jawa Tengah</option>
                    <option value="Lampung">Lampung</option>
                    <option value="Sumatera Utara">Sumatera Utara</option>
                  </select>
                </div>

                <div className="form-field half-width">
                  <label>Kota / Kabupaten</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  >
                    <option value="">-- Pilih Kota / Kabupaten --</option>
                    <option value="Palembang">Palembang</option>
                    <option value="Ogan Ilir (Indralaya)">Ogan Ilir (Indralaya)</option>
                    <option value="Prabumulih">Prabumulih</option>
                    <option value="Banyuasin">Banyuasin</option>
                    <option value="Jakarta Selatan">Jakarta Selatan</option>
                    <option value="Bandung">Bandung</option>
                    <option value="Surabaya">Surabaya</option>
                  </select>
                </div>

                <div className="form-field half-width">
                  <label>Kode Pos</label>
                  <input
                    type="text"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="Masukkan kode pos (opsional)"
                    autoComplete="off"
                  />
                </div>

                <div className="form-field half-width">
                  <label>Catatan Pesanan / Kado</label>
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Pesan kado, request warna, dll. (opsional)"
                    autoComplete="off"
                  />
                </div>
              </div>
            </div>

            {/* 2. Metode Pengiriman */}
            <div className="checkout-card">
              <div className="card-header-iconic">
                <div className="icon-circle">2</div>
                <h3>Metode Pengiriman</h3>
              </div>

              <div className="shipping-options-list">
                <label className="shipping-option-box active">
                  <div className="shipping-radio-wrap">
                    <input
                      type="radio"
                      name="shipping"
                      checked={true}
                      readOnly
                    />
                    <div>
                      <strong>Pengantaran Langsung Toko Se-Palembang</strong>
                      <p>Diantar langsung oleh tim Knot & Bloom dengan aman sampai ke alamatmu</p>
                    </div>
                  </div>
                  <span className={`shipping-price-tag ${isFreeShipping ? 'price-free-tag' : ''}`}>
                    {isFreeShipping ? 'GRATIS (Rp 0)' : 'Rp 5.000'}
                  </span>
                </label>

                {/* Info Box Ongkir Palembang */}
                <div
                  className="shipping-promo-notice"
                  style={{
                    backgroundColor: isFreeShipping ? '#ECFDF5' : '#FFF1F8',
                    border: `1px solid ${isFreeShipping ? '#A7F3D0' : '#FFD1E6'}`,
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    fontSize: '13px',
                    color: isFreeShipping ? '#065F46' : '#9D174D',
                    marginTop: '8px'
                  }}
                >
                  <Sparkles size={18} color={isFreeShipping ? '#059669' : '#E63985'} />
                  <span>
                    {isFreeShipping ? (
                      <strong>🎉 Selamat! Pembelianmu mencapai Rp 50.000+, kamu mendapatkan Gratis Ongkir!</strong>
                    ) : (
                      <>
                        Ongkir se-Palembang hanya <strong>Rp 5.000</strong>. Tambah belanja senilai <strong>{formatRupiah(50000 - subtotal)}</strong> lagi untuk <strong>GRATIS ONGKIR</strong>!
                      </>
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Metode Pembayaran */}
            <div className="checkout-card">
              <div className="card-header-iconic">
                <div className="icon-circle">3</div>
                <h3>Metode Pembayaran</h3>
              </div>

              <div className="payment-methods-selector">
                {/* Pilihan 1: QRIS Midtrans GoTo */}
                <label
                  className={`payment-method-option ${paymentMethod === 'QRIS' ? 'active' : ''}`}
                  onClick={() => setPaymentMethod('QRIS')}
                >
                  <div className="payment-method-radio-row">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="QRIS"
                      checked={paymentMethod === 'QRIS'}
                      onChange={() => setPaymentMethod('QRIS')}
                    />
                    <div className="payment-method-icon-box qris-icon">
                      <QrCode size={24} color="#E63985" />
                    </div>
                    <div className="payment-method-info">
                      <div className="payment-method-title-row">
                        <strong>QRIS Instan (Midtrans GoTo)</strong>
                        <span className="payment-method-badge recommended">Instan &amp; Otomatis</span>
                      </div>
                      <p>
                        Scan kode QR dengan GoPay, OVO, DANA, ShopeePay, LinkAja, atau Mobile Banking (BCA, BRI, Mandiri, BNI).
                      </p>
                    </div>
                  </div>
                </label>

                {/* Pilihan 2: COD */}
                <label
                  className={`payment-method-option ${paymentMethod === 'COD' ? 'active cod-active' : ''}`}
                  onClick={() => setPaymentMethod('COD')}
                >
                  <div className="payment-method-radio-row">
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="COD"
                      checked={paymentMethod === 'COD'}
                      onChange={() => setPaymentMethod('COD')}
                    />
                    <div className="payment-method-icon-box cod-icon">
                      <Banknote size={24} color="#15803D" />
                    </div>
                    <div className="payment-method-info">
                      <div className="payment-method-title-row">
                        <strong>Bayar di Tempat (COD — Cash on Delivery)</strong>
                        <span className="payment-method-badge cod">Tunai</span>
                      </div>
                      <p>
                        Siapkan uang tunai pas saat pengantar Knot &amp; Bloom tiba di depan pintumu (tanpa scan QR).
                      </p>
                    </div>
                  </div>
                </label>
              </div>

              <div className="security-guarantee-note">
                <ShieldCheck size={18} color="#059669" />
                <span>
                  {paymentMethod === 'QRIS'
                    ? 'Pembayaran QRIS diproses aman oleh Midtrans (GoTo Financial). Status lunas terverifikasi otomatis.'
                    : 'Transaksi COD dijamin aman 100%. Dilindungi Garansi 14 Hari Knot & Bloom.'}
                </span>
              </div>
            </div>
          </form>
        </div>

        {/* Right Column: Order Summary (Matching Mockup Screen 6) */}
        <div className="checkout-right-col">
          <div className="checkout-summary-card">
            <h3 className="summary-card-title">
              Ringkasan Belanja <span className="item-count-chip">({resolvedCartItems.length} item)</span>
            </h3>

            {/* Compact items list */}
            <div className="checkout-items-preview">
              {resolvedCartItems.map((item, idx) => (
                <div key={idx} className="checkout-item-row">
                  <div className="preview-img-box">
                    <img
                      src={getSafeProductImage(item.image, item.name)}
                      alt={item.name}
                      onError={(e) => handleProductImageError(e, item.name, item.image)}
                    />
                    <span className="preview-qty-badge">{item.quantity}</span>
                  </div>
                  <div className="preview-info">
                    <h5 className="preview-name">{item.name}</h5>
                    {item.selectedColor && (
                      <span className="preview-color">{item.selectedColor.name}</span>
                    )}
                  </div>
                  <div className="preview-price">
                    {formatRupiah(Number(item.price) * Number(item.quantity))}
                  </div>
                </div>
              ))}
            </div>

            <div className="divider-line" />

            {/* Calculations */}
            <div className="calc-rows">
              <div className="calc-row">
                <span>Subtotal</span>
                <span>{formatRupiah(subtotal)}</span>
              </div>
              <div className="calc-row">
                <span>Ongkir (Se-Palembang)</span>
                <span style={{ color: isFreeShipping ? '#059669' : '#1F2937', fontWeight: isFreeShipping ? '600' : 'normal' }}>
                  {isFreeShipping ? 'GRATIS (Rp 0)' : formatRupiah(shippingCost)}
                </span>
              </div>
              <div className="calc-row total-row">
                <span>Total Pembayaran</span>
                <span className="big-total-text">{formatRupiah(total)}</span>
              </div>
            </div>

            {/* Bayar Sekarang / Pesan Sekarang Button */}
            <button
              type="submit"
              form="checkout-form"
              className="btn-primary btn-pay-now-large"
              disabled={isProcessing}
            >
              <span>
                {isProcessing
                  ? 'Memproses Pesanan...'
                  : paymentMethod === 'QRIS'
                  ? 'Buat Pesanan & Tampilkan QRIS'
                  : 'Buat Pesanan (COD — Bayar Saat Pesanan Diantar)'}
              </span>
              <CheckCircle2 size={20} />
            </button>

            <div className="summary-footer-guarantee">
              <span>🛡️ Garansi kepuasan & pengerjaan rapi</span>
              <span>📦 Kemasan minim sampah & ramah lingkungan</span>
            </div>
          </div>
        </div>
      </div>

      {/* Success Modal / Invoice */}
      {isSuccessModalOpen && completedOrder && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setIsSuccessModalOpen(false);
            onBackToCart('account-replace');
          }}
        >
          <div
            className="order-success-modal fade-in"
            style={{ position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Tutup popup"
              onClick={() => {
                setIsSuccessModalOpen(false);
                onBackToCart('account-replace');
              }}
              style={{
                position: 'absolute',
                top: '12px',
                right: '12px',
                width: '44px',
                height: '44px',
                borderRadius: '50%',
                background: '#FAF4EE',
                color: '#484F4F',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '18px',
                fontWeight: 700
              }}
            >
              ✕
            </button>
            <div className="success-badge-top">
              <CheckCircle2 size={42} color="#059669" />
            </div>

            <h2>Pesanan Berhasil Dibuat! ♡</h2>
            <p className="order-num-text">
              Nomor Pesanan: <strong>#{completedOrder.id}</strong>
            </p>
            <p className="order-submsg">
              Terima kasih, {completedOrder.customer.name}! Tim Knot & Bloom akan segera merajut pesananmu dengan sepenuh hati.
            </p>

            {/* Visual Tracking Stepper: Step 1 (Dirajut) */}
            <div style={{ margin: '18px 0', textAlign: 'left' }}>
              <OrderTrackingStepper
                status={completedOrder.status || 'Dirajut'}
                orderDate={completedOrder.date}
                orderId={completedOrder.id}
                customerAddress={completedOrder.customer?.address}
                customerName={completedOrder.customer?.name}
                total={completedOrder.total}
                compact={true}
              />
            </div>

            {/* Payment Instructions Box */}
            <div className="payment-instruction-box">
              <div className="instr-header">
                <Banknote size={20} color="#10B981" />
                <h4>Metode: COD (Bayar Tunai Saat Pesanan Diantar)</h4>
              </div>

              <div
                className="cash-payment-info-box"
                style={{
                  background: '#F0FDF4',
                  border: '1px dashed #22C55E',
                  borderRadius: '12px',
                  padding: '16px',
                  margin: '14px 0',
                  textAlign: 'center'
                }}
              >
                <div
                  style={{
                    fontWeight: '700',
                    color: '#15803D',
                    marginBottom: '6px',
                    fontSize: '15px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px'
                  }}
                >
                  <Banknote size={20} />
                  <span>Siapkan Uang Tunai Pas Saat Pengantar Tiba!</span>
                </div>
                <p style={{ color: '#166534', fontSize: '13px', margin: 0, lineHeight: 1.5 }}>
                  Siapkan uang tunai pas sebesar <strong>{formatRupiah(completedOrder.total)}</strong> untuk dibayarkan langsung saat pesanan diantar ke alamatmu ya!
                </p>
                <div
                  style={{
                    marginTop: '10px',
                    fontSize: '12px',
                    color: '#4B5563',
                    backgroundColor: '#FFFFFF',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #DCFCE7'
                  }}
                >
                  🌸 Pesananmu langsung masuk antrean studio dan akan kami proses secepatnya!
                </div>
              </div>

              <div className="total-to-pay-box">
                <span>Total yang Perlu Disiapkan (COD):</span>
                <strong>{formatRupiah(completedOrder.total)}</strong>
              </div>
            </div>

            <div className="modal-actions-success">
              <button
                className="btn-primary"
                onClick={() => {
                  setIsSuccessModalOpen(false);
                  onBackToCart('account-replace');
                }}
              >
                <span>Lihat Pesanan di Akun Saya</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QRIS Payment Modal (Midtrans GoTo) */}
      <QrisPaymentModal
        isOpen={isQrisModalOpen}
        qrisData={qrisModalData}
        showToast={showToast}
        onPaymentPaid={() => {
          if (onRefreshOrders) onRefreshOrders();
        }}
        onDoneNavigate={() => {
          setIsQrisModalOpen(false);
          if (onRefreshOrders) onRefreshOrders();
          onBackToCart('account-replace');
        }}
        onClose={() => {
          setIsQrisModalOpen(false);
          onBackToCart('account-replace');
        }}
      />
    </div>
  );
}

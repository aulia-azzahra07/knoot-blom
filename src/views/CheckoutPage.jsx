import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ShieldCheck,
  ArrowLeft,
  Sparkles,
  Info,
  QrCode,
  Wallet,
  Banknote,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { createCashOrderDirectly, getLocalExpressApiBase } from '../services/orderService';
import {
  MIDTRANS_FALLBACK_DATA,
  createMidtransTransaction,
  fetchMidtransPaymentMethods
} from '../services/paymentService';
import { fetchProductsByIds } from '../services/productService';
import { getSafeProductImage, handleProductImageError } from '../utils/productImage';
import { supabase } from '../lib/supabase';
import OrderTrackingStepper from '../components/OrderTrackingStepper';
import QrisPaymentModal from '../components/QrisPaymentModal';

function renderCategoryIcon(category) {
  if (category === 'ewallet') return <Wallet size={16} color="#E63985" />;
  if (category === 'cod') return <Banknote size={16} color="#15803D" />;
  return <QrCode size={16} color="#E63985" />;
}

function renderChannelLogoIcon(channelId) {
  if (channelId === 'gopay') {
    return (
      <div
        className="midtrans-channel-icon-box"
        style={{ backgroundColor: '#E0F7FC', borderColor: '#B2EBF9' }}
        aria-hidden="true"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="10" fill="#00AED6" />
          <path d="M8.5 12.2C8.5 9.9 10.2 8.2 12.4 8.2C14.1 8.2 15.4 9.2 15.8 10.7H13.5C13.2 10.1 12.8 9.8 12.3 9.8C11.1 9.8 10.3 10.8 10.3 12.2C10.3 13.6 11.1 14.6 12.3 14.6C13.2 14.6 13.9 14.1 14.1 13.2H12.3V11.8H16C16.1 14.6 14.6 16.3 12.3 16.3C10.1 16.3 8.5 14.6 8.5 12.2Z" fill="#FFFFFF" />
        </svg>
      </div>
    );
  }

  if (channelId === 'shopeepay') {
    return (
      <div
        className="midtrans-channel-icon-box"
        style={{ backgroundColor: '#FFF0ED', borderColor: '#FFD6CE' }}
        aria-hidden="true"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M8.5 8V7C8.5 5.07 10.07 3.5 12 3.5C13.93 3.5 15.5 5.07 15.5 7V8" stroke="#EE4D2D" strokeWidth="1.9" strokeLinecap="round" />
          <rect x="4.5" y="7.5" width="15" height="13" rx="3.2" fill="#EE4D2D" />
          <path d="M14.2 11.2C14.2 10.6 13.3 10.2 12 10.2C10.8 10.2 9.9 10.7 9.9 11.5C9.9 12.2 10.6 12.5 12 12.8C13.4 13.1 14.3 13.5 14.3 14.5C14.3 15.5 13.3 16.2 11.9 16.2C10.6 16.2 9.6 15.7 9.5 14.8" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (channelId === 'cod') {
    return (
      <div
        className="midtrans-channel-icon-box"
        style={{ backgroundColor: '#DCFCE7', borderColor: '#BBF7D0' }}
        aria-hidden="true"
      >
        <Banknote size={22} color="#15803D" />
      </div>
    );
  }

  return (
    <div
      className="midtrans-channel-icon-box"
      style={{ backgroundColor: '#FFE8F3', borderColor: '#FFC9E2' }}
      aria-hidden="true"
    >
      <QrCode size={22} color="#E63985" />
    </div>
  );
}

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

  // Midtrans payment options (QRIS & E-Wallet) + COD Tunai
  const [paymentGroups, setPaymentGroups] = useState([]);
  const [paymentChannels, setPaymentChannels] = useState([]);
  const [selectedChannelId, setSelectedChannelId] = useState('qris');
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsError, setMethodsError] = useState('');
  const [isSandboxMidtrans, setIsSandboxMidtrans] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentModalData, setPaymentModalData] = useState(null);

  const loadMidtransMethods = useCallback(async () => {
    setMethodsLoading(true);
    setMethodsError('');
    try {
      const res = await fetchMidtransPaymentMethods();
      const rawChannels = Array.isArray(res?.channels) ? res.channels : [];
      const allowedIds = new Set(['qris', 'gopay', 'shopeepay']);
      const channels = rawChannels.filter((ch) => allowedIds.has(ch.id));
      const rawGroups = Array.isArray(res?.groups) ? res.groups : [];
      const groups = rawGroups
        .map((g) => ({
          ...g,
          channels: (g.channels || []).filter((ch) => allowedIds.has(ch.id))
        }))
        .filter((g) => g.channels.length > 0);

      setPaymentChannels(channels);
      setPaymentGroups(groups);
      setIsSandboxMidtrans(Boolean(res?.isSandbox));
      setSelectedChannelId((prev) => {
        if (prev === 'cod') return 'cod';
        if (prev && channels.some((c) => c.id === prev)) return prev;
        return channels[0]?.id || 'qris';
      });
    } catch (err) {
      console.error('[Checkout] Gagal memuat metode pembayaran Midtrans:', err);
      // Jika gagal akibat perubahan jaringan sesaat (ERR_NETWORK_CHANGED / Failed to fetch),
      // tetap tampilkan opsi Midtrans standar agar pembeli tidak terblokir.
      if (!err?.status) {
        setPaymentChannels(MIDTRANS_FALLBACK_DATA.channels);
        setPaymentGroups(MIDTRANS_FALLBACK_DATA.groups);
        setMethodsError('Koneksi sempat berubah saat memuat dari server. Menampilkan opsi Midtrans standar.');
      } else {
        setMethodsError(err?.message || 'Gagal memuat opsi pembayaran online dari Midtrans.');
      }
    } finally {
      setMethodsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMidtransMethods();
    const handleOnline = () => {
      loadMidtransMethods();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [loadMidtransMethods]);

  const isCodSelected = selectedChannelId === 'cod';
  const selectedChannel = isCodSelected
    ? { id: 'cod', label: 'Bayar di Tempat (COD — Cash on Delivery)', shortLabel: 'COD' }
    : paymentChannels.find((ch) => ch.id === selectedChannelId) || paymentChannels[0] || null;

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

  // Aturan Ongkir: Minimal pembelian Rp 50.000 Gratis Ongkir, se-Palembang flat Rp 5.000
  const isFreeShipping = subtotal >= 50000;
  const shippingCost = isFreeShipping ? 0 : 5000;
  const total = subtotal + shippingCost;

  const formatRupiah = (val) => 'Rp ' + Number(val).toLocaleString('id-ID');

  const handlePlaceOrder = async (e) => {
    e.preventDefault();

    if (!fullName.trim() || !phone.trim() || !address.trim()) {
      showToast('Mohon lengkapi nama, nomor HP, dan alamat terlebih dahulu.');
      return;
    }
    if (resolvedCartItems.length === 0) {
      showToast('Keranjang belanja masih kosong.');
      return;
    }
    if (!selectedChannelId) {
      showToast('Mohon pilih metode pembayaran terlebih dahulu.');
      return;
    }

    const { data: { user: authUser }, error: authCheckError } = await supabase.auth.getUser();
    if (authCheckError || !authUser) {
      showToast('Kamu harus login terlebih dahulu untuk membuat pesanan.');
      if (onBackToCart) onBackToCart();
      return;
    }

    try {
      setIsProcessing(true);

      // Verifikasi harga terbaru langsung dari tabel `products` di Supabase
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

      // ── CABANG 1: COD (BAYAR DI TEMPAT) ────────────────────────────────────
      if (selectedChannelId === 'cod') {
        let result = null;
        const localApiBase = getLocalExpressApiBase();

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
                  selectedColor: item.selectedColor?.name || item.selectedColor || null
                }))
              })
            });

            const json = await response.json();
            if (response.ok && json.success) {
              result = json;
            } else {
              const serverErr = new Error(json.message || 'Gagal membuat pesanan melalui server.');
              serverErr.isServerError = true;
              throw serverErr;
            }
          } catch (backendErr) {
            if (backendErr?.isServerError) throw backendErr;
            console.warn('[Checkout] Backend offline, beralih ke Supabase langsung...');
          }
        }

        if (!result) {
          result = await createCashOrderDirectly({
            customerName: fullName.trim(),
            phone: phone.trim(),
            address: formattedAddress,
            subtotal: verifiedSubtotal,
            shippingCost: verifiedShippingCost,
            total: verifiedTotal,
            notes: orderNotes.trim(),
            cartItems: verifiedCartItems
          });
        }

        if (!result || !result.success || !result.orderId) {
          throw new Error('Respons tidak valid dari server. Pesanan mungkin tidak tersimpan.');
        }

        const finalSubtotal = result.subtotal ?? verifiedSubtotal;
        const finalShippingCost = result.shippingCost ?? verifiedShippingCost;
        const finalTotal = result.total ?? verifiedTotal;

        const codOrder = {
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
            customerName: fullName.trim()
          }));
        } catch (_) {}

        try { confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } }); } catch (_) {}

        if (onOrderSuccess) onOrderSuccess(codOrder);
        setCompletedOrder(codOrder);
        setIsSuccessModalOpen(true);
        return;
      }

      // ── CABANG 2: PEMBAYARAN ONLINE MIDTRANS (QRIS / GOPAY / SHOPEEPAY) ────
      const txRes = await createMidtransTransaction({
        channelId: selectedChannelId,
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
          selectedColor: item.selectedColor?.name || item.selectedColor || null
        }))
      });

      const newOrder = {
        id: txRes.orderNumber,
        orderId: txRes.orderId,
        dbId: txRes.orderId,
        date: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }),
        items: verifiedCartItems.map((item) => ({ ...item })),
        subtotal: txRes.subtotal ?? verifiedSubtotal,
        shippingCost: txRes.shippingCost ?? verifiedShippingCost,
        total: txRes.total ?? verifiedTotal,
        paymentMethod: txRes.paymentMethod || selectedChannel?.label || 'Midtrans',
        paymentStatus: 'belum_dibayar',
        orderStatus: 'Dirajut',
        status: 'Dirajut',
        payments: [
          {
            provider: 'midtrans',
            transaction_id: txRes.transactionId,
            payment_type: txRes.channelId || selectedChannelId,
            transaction_status: 'pending',
            gross_amount: txRes.total ?? verifiedTotal,
            qr_string: txRes.storedPaymentString || txRes.qrString || null,
            qr_url: txRes.qrUrl || txRes.deeplinkUrl || null,
            expiry_time: txRes.expiryTime
          }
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
          orderNumber: txRes.orderNumber,
          orderId: txRes.orderId,
          paymentMethod: newOrder.paymentMethod,
          total: newOrder.total,
          customerName: fullName.trim()
        }));
      } catch (_) {}

      if (onOrderSuccess) onOrderSuccess(newOrder);

      setPaymentModalData({
        orderId: txRes.orderId,
        orderNumber: txRes.orderNumber,
        total: newOrder.total,
        channelId: txRes.channelId || selectedChannelId,
        channelLabel: txRes.channelLabel || selectedChannel?.label || newOrder.paymentMethod,
        category: txRes.category || selectedChannel?.category || 'qris',
        paymentType: txRes.paymentType || null,
        bank: txRes.bank || null,
        vaNumber: txRes.vaNumber || null,
        billerCode: txRes.billerCode || null,
        billKey: txRes.billKey || null,
        paymentCode: txRes.paymentCode || null,
        qrString: txRes.qrString || null,
        qrUrl: txRes.qrUrl || null,
        qrDirectUrl: txRes.qrDirectUrl || null,
        deeplinkUrl: txRes.deeplinkUrl || null,
        simulatorUrl: txRes.simulatorUrl || 'https://simulator.sandbox.midtrans.com/',
        simulatorLabel: txRes.simulatorLabel || 'Midtrans Payment Simulator',
        expiryTime: txRes.expiryTime,
        isSandbox: Boolean(txRes.isSandbox)
      });
      setIsPaymentModalOpen(true);
    } catch (error) {
      console.error('[Checkout] ❌ Error:', error);
      const userMessage = error.message || 'Terjadi kesalahan saat membuat pesanan. Silakan coba lagi.';
      showToast(`❌ ${userMessage}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="checkout-page-view container fade-in">
      <div className="checkout-header-bar">
        <button className="back-btn" onClick={onBackToCart}>
          <ArrowLeft size={18} />
          <span>Kembali ke Keranjang</span>
        </button>
        <h1 className="checkout-main-title">
          Formulir Pemesanan &amp; Checkout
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
                <h3>Informasi Penerima &amp; Alamat Pengiriman</h3>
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
                      <p>Diantar langsung oleh tim Knot &amp; Bloom dengan aman sampai ke alamatmu</p>
                    </div>
                  </div>
                  <span className={`shipping-price-tag ${isFreeShipping ? 'price-free-tag' : ''}`}>
                    {isFreeShipping ? 'GRATIS (Rp 0)' : 'Rp 5.000'}
                  </span>
                </label>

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

            {/* 3. Metode Pembayaran (QRIS & E-Wallet Midtrans + COD) */}
            <div className="checkout-card">
              <div className="card-header-iconic midtrans-card-header">
                <div className="card-header-title-wrap">
                  <div className="icon-circle">3</div>
                  <h3>Metode Pembayaran</h3>
                </div>
                <span className="midtrans-powered-pill">
                  <ShieldCheck size={14} />
                  <span>Midtrans &amp; COD{isSandboxMidtrans ? ' • Sandbox' : ''}</span>
                </span>
              </div>

              {methodsLoading ? (
                <div className="midtrans-methods-loading">
                  <RefreshCw size={18} className="spin-icon" color="#E63985" />
                  <span>Mengambil opsi pembayaran dari Midtrans...</span>
                </div>
              ) : (
                <div className="midtrans-groups-stack">
                  {methodsError && (
                    <div className="midtrans-methods-error">
                      <div className="midtrans-error-text">
                        <AlertCircle size={18} color="#DC2626" />
                        <span>{methodsError}</span>
                      </div>
                      <button
                        type="button"
                        className="btn-outline-pink btn-sm"
                        onClick={loadMidtransMethods}
                      >
                        <RefreshCw size={14} />
                        <span>Muat Ulang</span>
                      </button>
                    </div>
                  )}

                  {paymentGroups.map((group) => {
                    const isSingleFeatured = group.channels.length === 1;
                    return (
                      <div key={group.id} className="midtrans-group-block">
                        <div className="midtrans-group-head">
                          <div className="midtrans-group-title">
                            {renderCategoryIcon(group.id)}
                            <span>{group.title}</span>
                          </div>
                          <span className="midtrans-group-sub">{group.subtitle}</span>
                        </div>

                        <div className={isSingleFeatured ? 'midtrans-single-grid' : 'midtrans-channels-grid'}>
                          {group.channels.map((ch) => {
                            const isSelected = selectedChannelId === ch.id;
                            return (
                              <label
                                key={ch.id}
                                className={`midtrans-channel-card ${isSingleFeatured ? 'featured' : ''} ${isSelected ? 'active' : ''}`}
                              >
                                <div className="midtrans-channel-row">
                                  <input
                                    type="radio"
                                    name="paymentMethod"
                                    value={ch.id}
                                    checked={isSelected}
                                    onChange={() => setSelectedChannelId(ch.id)}
                                    className="midtrans-channel-radio-dot"
                                  />
                                  {renderChannelLogoIcon(ch.id)}
                                  <div className="midtrans-channel-text">
                                    <div className="midtrans-channel-name-row">
                                      <strong>{ch.label}</strong>
                                      {ch.badge && (
                                        <span className="payment-method-badge recommended">{ch.badge}</span>
                                      )}
                                    </div>
                                    <p className="midtrans-channel-desc">{ch.description}</p>
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {/* Bayar di Tempat (COD — Cash on Delivery) */}
                  <div className="midtrans-group-block">
                    <div className="midtrans-group-head">
                      <div className="midtrans-group-title">
                        {renderCategoryIcon('cod')}
                        <span>Bayar di Tempat (Tunai)</span>
                      </div>
                      <span className="midtrans-group-sub">Bayar langsung saat kurir studio tiba</span>
                    </div>

                    <div className="midtrans-single-grid">
                      <label className={`midtrans-channel-card featured cod-card ${isCodSelected ? 'active cod-active' : ''}`}>
                        <div className="midtrans-channel-row">
                          <input
                            type="radio"
                            name="paymentMethod"
                            value="cod"
                            checked={isCodSelected}
                            onChange={() => setSelectedChannelId('cod')}
                            className="midtrans-channel-radio-dot cod-dot"
                          />
                          {renderChannelLogoIcon('cod')}
                          <div className="midtrans-channel-text">
                            <div className="midtrans-channel-name-row">
                              <strong>Bayar di Tempat (COD — Cash on Delivery)</strong>
                              <span className="payment-method-badge cod">Tunai</span>
                            </div>
                            <p className="midtrans-channel-desc">
                              Siapkan uang tunai pas saat pengantar Knot &amp; Bloom tiba di depan pintumu (tanpa scan QR).
                            </p>
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              <div className="security-guarantee-note">
                <ShieldCheck size={18} color="#059669" />
                <span>
                  {isCodSelected
                    ? 'Transaksi COD dijamin aman 100%. Dilindungi Garansi 14 Hari Knot & Bloom.'
                    : 'Pembayaran online (QRIS, GoPay, ShopeePay) diproses aman oleh Midtrans dengan verifikasi otomatis.'}
                </span>
              </div>
            </div>
          </form>
        </div>

        {/* Right Column: Order Summary */}
        <div className="checkout-right-col">
          <div className="checkout-summary-card">
            <h3 className="summary-card-title">
              Ringkasan Belanja <span className="item-count-chip">({resolvedCartItems.length} item)</span>
            </h3>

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
                      <span className="preview-color">{item.selectedColor.name || item.selectedColor}</span>
                    )}
                  </div>
                  <div className="preview-price">
                    {formatRupiah(Number(item.price) * Number(item.quantity))}
                  </div>
                </div>
              ))}
            </div>

            <div className="divider-line" />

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

            <button
              type="submit"
              form="checkout-form"
              className="btn-primary btn-pay-now-large"
              disabled={isProcessing || (methodsLoading && !isCodSelected) || !selectedChannelId}
            >
              <span>
                {isProcessing
                  ? 'Memproses Pesanan...'
                  : isCodSelected
                  ? 'Buat Pesanan (COD — Bayar Tunai)'
                  : selectedChannel
                  ? `Bayar via ${selectedChannel.shortLabel}`
                  : 'Bayar via Midtrans'}
              </span>
              <CheckCircle2 size={20} />
            </button>

            <div className="summary-footer-guarantee">
              <span>🛡️ Pembayaran resmi Midtrans &amp; COD aman</span>
              <span>📦 Kemasan minim sampah &amp; ramah lingkungan</span>
            </div>
          </div>
        </div>
      </div>

      {/* Success Modal / Invoice untuk COD */}
      {isSuccessModalOpen && completedOrder &&
        createPortal(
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
                Terima kasih, {completedOrder.customer.name}! Tim Knot &amp; Bloom akan segera merajut pesananmu dengan sepenuh hati.
              </p>

              <div style={{ margin: '18px 0', textAlign: 'left' }}>
                <OrderTrackingStepper
                  status={completedOrder.status || 'Dirajut'}
                  orderDate={completedOrder.date}
                  orderId={completedOrder.id}
                  customerAddress={completedOrder.customer?.address}
                  customerName={completedOrder.customer?.name}
                  total={completedOrder.total}
                  paymentMethod="COD"
                  compact={true}
                />
              </div>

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
          </div>,
          document.body
        )}

      {/* Modal Pembayaran Midtrans (QRIS, GoPay, ShopeePay) */}
      <QrisPaymentModal
        isOpen={isPaymentModalOpen}
        qrisData={paymentModalData}
        showToast={showToast}
        onPaymentPaid={() => {
          if (onRefreshOrders) onRefreshOrders();
        }}
        onDoneNavigate={() => {
          setIsPaymentModalOpen(false);
          if (onRefreshOrders) onRefreshOrders();
          onBackToCart('account-replace');
        }}
        onClose={() => {
          setIsPaymentModalOpen(false);
          onBackToCart('account-replace');
        }}
      />
    </div>
  );
}

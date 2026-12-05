import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2,
  ShieldCheck,
  ArrowLeft,
  Sparkles,
  Info,
  QrCode,
  Building2,
  Wallet,
  Store,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { createMidtransTransaction, fetchMidtransPaymentMethods } from '../services/paymentService';
import { fetchProductsByIds } from '../services/productService';
import { getSafeProductImage, handleProductImageError } from '../utils/productImage';
import { supabase } from '../lib/supabase';
import QrisPaymentModal from '../components/QrisPaymentModal';

function renderCategoryIcon(category) {
  if (category === 'bank_transfer') return <Building2 size={16} color="#E63985" />;
  if (category === 'ewallet') return <Wallet size={16} color="#E63985" />;
  if (category === 'cstore') return <Store size={16} color="#E63985" />;
  return <QrCode size={16} color="#E63985" />;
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

  // Midtrans payment options state (diambil langsung dari backend Midtrans /api/midtrans-methods)
  const [paymentGroups, setPaymentGroups] = useState([]);
  const [paymentChannels, setPaymentChannels] = useState([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodsError, setMethodsError] = useState('');
  const [isSandboxMidtrans, setIsSandboxMidtrans] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentModalData, setPaymentModalData] = useState(null);

  const loadMidtransMethods = useCallback(async () => {
    setMethodsLoading(true);
    setMethodsError('');
    try {
      const res = await fetchMidtransPaymentMethods();
      const channels = Array.isArray(res?.channels) ? res.channels : [];
      const groups = Array.isArray(res?.groups) ? res.groups : [];
      setPaymentChannels(channels);
      setPaymentGroups(groups);
      setIsSandboxMidtrans(Boolean(res?.isSandbox));
      setSelectedChannelId((prev) => {
        if (prev && channels.some((c) => c.id === prev)) return prev;
        return channels[0]?.id || 'qris';
      });
    } catch (err) {
      console.error('[Checkout] Gagal memuat metode pembayaran Midtrans:', err);
      setMethodsError(err?.message || 'Gagal memuat opsi pembayaran dari Midtrans.');
    } finally {
      setMethodsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMidtransMethods();
  }, [loadMidtransMethods]);

  const selectedChannel =
    paymentChannels.find((ch) => ch.id === selectedChannelId) ||
    paymentChannels[0] ||
    null;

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
      showToast('Mohon pilih metode pembayaran Midtrans terlebih dahulu.');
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
      const userMessage = error.message || 'Terjadi kesalahan saat membuat pesanan Midtrans. Silakan coba lagi.';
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
        {/* Left Column: Delivery & Midtrans Payment Forms */}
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

            {/* 3. Metode Pembayaran (Langsung dari Midtrans, disesuaikan dengan UI Knot & Bloom) */}
            <div className="checkout-card">
              <div className="card-header-iconic midtrans-card-header">
                <div className="card-header-title-wrap">
                  <div className="icon-circle">3</div>
                  <h3>Metode Pembayaran</h3>
                </div>
                <span className="midtrans-powered-pill">
                  <ShieldCheck size={14} />
                  <span>Midtrans Payment{isSandboxMidtrans ? ' • Sandbox' : ''}</span>
                </span>
              </div>

              {methodsLoading ? (
                <div className="midtrans-methods-loading">
                  <RefreshCw size={18} className="spin-icon" color="#E63985" />
                  <span>Mengambil opsi pembayaran langsung dari Midtrans...</span>
                </div>
              ) : methodsError ? (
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
              ) : (
                <div className="midtrans-groups-stack">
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
                                <input
                                  type="radio"
                                  name="midtransChannel"
                                  value={ch.id}
                                  checked={isSelected}
                                  onChange={() => setSelectedChannelId(ch.id)}
                                  className="midtrans-channel-radio"
                                />
                                <div className="midtrans-channel-row">
                                  <span
                                    className="midtrans-channel-chip"
                                    style={{
                                      backgroundColor: `${ch.accentColor || '#E63985'}15`,
                                      color: ch.accentColor || '#E63985',
                                      borderColor: `${ch.accentColor || '#E63985'}30`
                                    }}
                                  >
                                    {ch.shortLabel}
                                  </span>
                                  <div className="midtrans-channel-text">
                                    <div className="midtrans-channel-name-row">
                                      <strong>{ch.label}</strong>
                                      {ch.badge && isSingleFeatured && (
                                        <span className="payment-method-badge recommended">{ch.badge}</span>
                                      )}
                                    </div>
                                    {(isSingleFeatured || isSelected) && (
                                      <p className="midtrans-channel-desc">{ch.description}</p>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="security-guarantee-note">
                <ShieldCheck size={18} color="#059669" />
                <span>
                  {selectedChannel
                    ? `Dipilih: ${selectedChannel.label} via Midtrans. Status pembayaran diverifikasi otomatis secara real-time.`
                    : 'Semua transaksi diproses aman dan terverifikasi otomatis melalui Midtrans.'}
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
              disabled={isProcessing || methodsLoading || !selectedChannelId}
            >
              <span>
                {isProcessing
                  ? 'Membuat Pembayaran Midtrans...'
                  : selectedChannel
                  ? `Bayar via ${selectedChannel.shortLabel}`
                  : 'Bayar via Midtrans'}
              </span>
              <CheckCircle2 size={20} />
            </button>

            <div className="summary-footer-guarantee">
              <span>🛡️ Pembayaran resmi terintegrasi Midtrans</span>
              <span>📦 Kemasan minim sampah &amp; ramah lingkungan</span>
            </div>
          </div>
        </div>
      </div>

      {/* Midtrans Payment Modal (QRIS, VA Bank, E-Wallet, Gerai Retail) */}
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

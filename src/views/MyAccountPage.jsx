import React, { useState, useEffect } from 'react';
import {
  User,
  ShoppingBag,
  Heart,
  MapPin,
  Settings,
  LogOut,
  Clock,
  CheckCircle,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Sparkles,
  MessageCircle,
  Search,
  ArrowLeft,
  ShieldAlert,
  AlertTriangle,
  Copy,
  Check,
  Truck,
  Package,
  Calendar,
  CheckCircle2,
  FileText,
  Star,
  XCircle,
  RotateCcw,
  QrCode,
  RefreshCw
} from 'lucide-react';
import ProductCard from '../components/ProductCard';
import OrderTrackingStepper from '../components/OrderTrackingStepper';
import CustomerAdminChat from '../components/CustomerAdminChat';
import QrisPaymentModal from '../components/QrisPaymentModal';
import {
  checkQrisPaymentStatus,
  extractPaymentModalData,
  isMidtransOrder
} from '../services/paymentService';
import { getSafeProductImage, handleProductImageError } from '../utils/productImage';
import {
  getOrCreateCustomerConversation,
  getCustomerUnreadCount,
  subscribeToConversationMessages
} from '../services/adminChatService';
import {
  fetchReviewsByOrder,
  submitProductReview
} from '../services/reviewService';

export default function MyAccountPage({
  userOrders,
  ordersError = null,
  onRetryOrders = null,
  wishlist,
  allProducts,
  onSelectProduct,
  onAddToCart,
  onToggleWishlist,
  activeTab = 'dashboard',
  trackingOnly = false,
  showToast,
  onSwitchRole,
  currentUser = null,
  onLogout = null,
  onOpenChatWithOrder = null,
  onUpdateOrderStatus = null,
  onNavigate = null,
  _onNavigate = null,
  onReviewSubmitted = null,
  selectedOrderId = null,
  onOpenOrderDetail = null,
  onCloseOrderDetail = null
}) {
  const [currentTab, setCurrentTab] = useState(activeTab || 'orders');
  const [expandedOrderIds, setExpandedOrderIds] = useState({});

  // Sinkronkan tab dengan route URL (/lacak-pesanan, /wishlist, /chat)
  useEffect(() => {
    if (activeTab) {
      setCurrentTab(activeTab);
    }
  }, [activeTab]);

  // Navigasi Tampilan Tracking: 'list' (Halaman Pesanan Saya) vs 'detail' (Halaman Detail Tracking)
  const [trackingViewMode, setTrackingViewMode] = useState('list');
  const [selectedTrackingOrder, setSelectedTrackingOrder] = useState(null);
  const [copiedResi, setCopiedResi] = useState(false);
  const [selectedOrderForChat, setSelectedOrderForChat] = useState(null);
  const [customerUnreadCount, setCustomerUnreadCount] = useState(0);

  // State ulasan produk untuk pesanan berstatus 'Selesai'
  const [orderReviews, setOrderReviews] = useState({});
  const [reviewDrafts, setReviewDrafts] = useState({});
  const [submittingReviewKey, setSubmittingReviewKey] = useState(null);

  // State modal QRIS & cek status pembayaran QRIS
  const [isQrisModalOpen, setIsQrisModalOpen] = useState(false);
  const [qrisModalData, setQrisModalData] = useState(null);
  const [checkingQrisOrderId, setCheckingQrisOrderId] = useState(null);

  const handleOpenOrCheckQris = async (order) => {
    if (!order) return;
    const modalData = extractPaymentModalData(order);

    if (modalData) {
      setQrisModalData(modalData);
      setIsQrisModalOpen(true);
      return;
    }

    setCheckingQrisOrderId(order.id);
    try {
      const res = await checkQrisPaymentStatus(order.id);
      if (res.paid || res.paymentStatus === 'dibayar') {
        if (showToast) showToast('🎉 Pembayaran Midtrans pesanan ini sudah lunas!');
        if (onRetryOrders) await onRetryOrders();
      } else {
        if (showToast) showToast(`Status pembayaran #${order.id}: ${res.transactionStatus || 'pending'}.`);
        if (onRetryOrders) await onRetryOrders();
      }
    } catch (err) {
      if (showToast) showToast(`❌ ${err.message || 'Gagal memeriksa status pembayaran.'}`);
    } finally {
      setCheckingQrisOrderId(null);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const orderDbId = selectedTrackingOrder?.dbId;
    if (trackingViewMode !== 'detail' || !orderDbId) {
      setOrderReviews({});
      return;
    }

    fetchReviewsByOrder(orderDbId).then((rows) => {
      if (!isMounted) return;
      const map = {};
      (rows || []).forEach((r) => {
        if (r.product_id) map[r.product_id] = r;
      });
      setOrderReviews(map);
    });

    return () => {
      isMounted = false;
    };
  }, [trackingViewMode, selectedTrackingOrder?.dbId]);

  const handleReviewDraftChange = (productId, patch) => {
    setReviewDrafts((prev) => ({
      ...prev,
      [productId]: {
        rating: prev[productId]?.rating || 5,
        comment: prev[productId]?.comment || '',
        ...patch
      }
    }));
  };

  const handleSubmitOrderReview = async (e, order, item) => {
    e.preventDefault();
    const productId = item.productId || item.id;
    const orderDbId = order.dbId;
    const draft = reviewDrafts[productId] || { rating: 5, comment: '' };

    if (!currentUser?.id) {
      if (showToast) showToast('Silakan login terlebih dahulu untuk mengirim ulasan.');
      return;
    }
    if (!draft.comment.trim()) {
      if (showToast) showToast('Mohon tulis komentar ulasanmu terlebih dahulu.');
      return;
    }

    setSubmittingReviewKey(productId);
    try {
      const saved = await submitProductReview({
        userId: currentUser.id,
        productId,
        orderId: orderDbId,
        customerName: currentUser.name || order.customer?.name || 'Pelanggan',
        rating: draft.rating || 5,
        comment: draft.comment
      });

      setOrderReviews((prev) => ({ ...prev, [productId]: saved }));
      setReviewDrafts((prev) => ({ ...prev, [productId]: { rating: 5, comment: '' } }));
      if (showToast) showToast('Terima kasih! Ulasanmu berhasil dikirim.');
      if (onReviewSubmitted) onReviewSubmitted();
    } catch (err) {
      console.error('[MyAccountPage] Gagal kirim ulasan:', err);
      if (showToast) showToast(`❌ ${err.message || 'Gagal mengirim ulasan.'}`);
    } finally {
      setSubmittingReviewKey(null);
    }
  };

  // Pantau pesan belum dibaca dari admin
  useEffect(() => {
    if (!currentUser?.id) return;
    let isMounted = true;
    let unsub = () => { };

    getOrCreateCustomerConversation(currentUser.id, currentUser.name)
      .then((conv) => {
        if (!isMounted || !conv) return;
        getCustomerUnreadCount(conv.id).then((count) => {
          if (isMounted) setCustomerUnreadCount(count);
        });

        unsub = subscribeToConversationMessages(conv.id, (newMsg) => {
          if (newMsg.sender_role === 'admin') {
            getCustomerUnreadCount(conv.id).then((count) => {
              if (isMounted) setCustomerUnreadCount(count);
            });
          }
        });
      })
      .catch((err) => console.warn('[MyAccountPage] Chat init:', err));

    return () => {
      isMounted = false;
      unsub();
    };
  }, [currentUser]);

  // Filter & Search Pelacakan Pesanan
  const [trackingSearch, setTrackingSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const toggleOrderExpand = (orderId) => {
    setExpandedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const formatRupiah = (val) => 'Rp ' + Number(val).toLocaleString('id-ID');

  const wishlistProducts = allProducts.filter((p) => wishlist.includes(p.id));
  const rawOrdersList = Array.isArray(userOrders) ? userOrders : [];

  // ========================================================
  // KEAMANAN: HANYA TAMPILKAN PESANAN MILIK USER YANG LOGIN
  // Filter ketat berdasarkan user_id dari sesi login pengguna
  // ========================================================
  const loggedInUserId = currentUser?.id || null;
  const isCustomerRole = currentUser?.role === 'customer';

  // Saring pesanan dari database: hanya yang user_id-nya sesuai dengan akun yang login
  const authorizedUserOrders = loggedInUserId
    ? rawOrdersList.filter((o) => o.user_id === loggedInUserId || o.userId === loggedInUserId)
    : [];

  const activeOrdersPool = authorizedUserOrders;

  const isCancelledOrder = (order) =>
    String(order?.status || '').toLowerCase().trim() === 'dibatalkan';

  const formatCancellationDate = (order) => {
    const cancelEntry = Array.isArray(order?.history)
      ? [...order.history]
          .reverse()
          .find((h) => String(h?.status || '').toLowerCase().includes('batal'))
      : null;
    const rawTs =
      cancelEntry?.created_at ||
      order?.raw?.updated_at ||
      order?.created_at ||
      order?.date;
    if (!rawTs) return '';
    if (typeof rawTs === 'string' && rawTs.includes('WIB')) return rawTs;
    try {
      const d = new Date(rawTs);
      if (Number.isNaN(d.getTime())) return String(rawTs);
      return (
        d.toLocaleString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        }) + ' WIB'
      );
    } catch {
      return String(rawTs);
    }
  };

  // Urutkan selalu dari yang terbaru (created_at DESC)
  const sortedOrdersPool = [...activeOrdersPool].sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return timeB - timeA;
  });

  // Pisahkan pesanan aktif/selesai dari pesanan Dibatalkan
  const nonCancelledOrders = sortedOrdersPool.filter((o) => !isCancelledOrder(o));
  const cancelledOrders = sortedOrdersPool.filter((o) => isCancelledOrder(o));

  // Hitung jumlah tiap chip filter secara konsisten
  const dirajutCount = nonCancelledOrders.filter(
    (o) => String(o.status || '').toLowerCase().trim() === 'dirajut'
  ).length;
  const packingCount = nonCancelledOrders.filter(
    (o) => String(o.status || '').toLowerCase().trim() === 'packing'
  ).length;
  const diantarCount = nonCancelledOrders.filter((o) => {
    const st = String(o.status || '').toLowerCase().trim();
    return st === 'diantar' || st.includes('diantar');
  }).length;
  const selesaiCount = nonCancelledOrders.filter(
    (o) => String(o.status || '').toLowerCase().trim() === 'selesai'
  ).length;
  const cancelledCount = cancelledOrders.length;

  // Filter berdasarkan chip status aktif, lalu pencarian di dalam filter tersebut
  // Default & "Semua" HANYA menampilkan pesanan aktif & selesai (TIDAK termasuk Dibatalkan)
  const filteredOrders = sortedOrdersPool.filter((order) => {
    const st = String(order.status || '').toLowerCase().trim();
    let matchesStatus = false;

    if (statusFilter === 'all') {
      matchesStatus = st !== 'dibatalkan';
    } else if (statusFilter === 'dirajut') {
      matchesStatus = st === 'dirajut';
    } else if (statusFilter === 'packing') {
      matchesStatus = st === 'packing';
    } else if (statusFilter === 'diantar') {
      matchesStatus = st === 'diantar' || st.includes('diantar');
    } else if (statusFilter === 'selesai') {
      matchesStatus = st === 'selesai';
    } else if (statusFilter === 'dibatalkan') {
      matchesStatus = st === 'dibatalkan';
    }

    if (!matchesStatus) return false;

    const q = trackingSearch.toLowerCase().trim();
    if (!q) return true;
    const idMatch = String(order.id || '').toLowerCase().includes(q);
    const summaryMatch = String(order.itemsSummary || '').toLowerCase().includes(q);
    const itemsNameMatch = Array.isArray(order.items)
      ? order.items.some((item) => String(item?.name || '').toLowerCase().includes(q))
      : false;
    const addressMatch = String(order.customer?.address || '').toLowerCase().includes(q);
    return idMatch || summaryMatch || itemsNameMatch || addressMatch;
  });

  // Hitung status pesanan untuk statistik Dashboard (TIDAK menghitung pesanan Dibatalkan)
  const activeOrdersCount = dirajutCount + packingCount + diantarCount;
  const completedOrdersCount = selesaiCount;

  // Cek produk pada pesanan yang masih aktif & memiliki stok (untuk tombol "Beli Lagi")
  const getReorderableProducts = (order) => {
    if (!Array.isArray(order?.items) || !Array.isArray(allProducts) || allProducts.length === 0) {
      return [];
    }
    const matched = [];
    for (const item of order.items) {
      const prodId = item.productId || item.id;
      const baseName = String(item.name || '').split(' - ')[0].trim().toLowerCase();
      const prod = allProducts.find(
        (p) =>
          p.is_active !== false &&
          ((prodId && p.id === prodId) ||
            (baseName && String(p.name || '').toLowerCase() === baseName))
      );
      if (!prod) continue;

      const activeVars = Array.isArray(prod.variants)
        ? prod.variants.filter((v) => v.is_active !== false)
        : [];
      if (activeVars.length > 0) {
        const variantPart = String(item.name || '').includes(' - ')
          ? String(item.name).split(' - ').slice(1).join(' - ').trim().toLowerCase()
          : '';
        const preferredVar =
          activeVars.find(
            (v) =>
              variantPart &&
              String(v.name || '').toLowerCase() === variantPart &&
              (Number(v.stock) || 0) > 0
          ) || activeVars.find((v) => (Number(v.stock) || 0) > 0);
        if (!preferredVar) continue;
        matched.push({
          ...prod,
          quantity: Math.min(Math.max(1, Number(item.quantity) || 1), Number(preferredVar.stock) || 1),
          variant_id: preferredVar.id,
          selectedColor: preferredVar
        });
      } else if ((Number(prod.stock) || 0) > 0) {
        matched.push({
          ...prod,
          quantity: Math.min(Math.max(1, Number(item.quantity) || 1), Number(prod.stock) || 1),
          selectedColor: null
        });
      }
    }
    return matched;
  };

  const handleReorderOrder = (order) => {
    const itemsToAdd = getReorderableProducts(order);
    if (itemsToAdd.length === 0) {
      if (showToast) showToast('Produk pada pesanan ini sudah tidak tersedia atau stok habis.');
      return;
    }
    itemsToAdd.forEach((prod) => {
      if (onAddToCart) onAddToCart(prod);
    });
  };

  const userName = currentUser?.name || '';
  const userEmail = currentUser?.email || '';
  const userAvatar =
    currentUser?.avatar ||
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80';

  // Sinkronkan URL /pesanan/:orderId dengan tampilan Detail Pesanan / Tracking
  useEffect(() => {
    if (!selectedOrderId) {
      setTrackingViewMode('list');
      setSelectedTrackingOrder(null);
      return;
    }
    const found = authorizedUserOrders.find(
      (o) => String(o.id) === String(selectedOrderId) || String(o.dbId) === String(selectedOrderId)
    );
    if (found) {
      setCurrentTab('orders');
      setSelectedTrackingOrder(found);
      setTrackingViewMode('detail');
    }
  }, [selectedOrderId, userOrders]);

  // Handler Buka Detail Tracking Pesanan
  const handleOpenTrackingDetail = (order) => {
    setSelectedTrackingOrder(order);
    setTrackingViewMode('detail');
    if (onOpenOrderDetail && order?.id) {
      onOpenOrderDetail(order.id);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handler Kembali ke Daftar Pesanan
  const handleBackToOrderList = () => {
    setTrackingViewMode('list');
    setSelectedTrackingOrder(null);
    if (onCloseOrderDetail) {
      onCloseOrderDetail();
    }
  };

  return (
    <div className="account-page-view container fade-in">
      <div className={`account-layout-grid ${trackingOnly ? 'tracking-only-grid' : ''}`}>
        {/* Left Sidebar Menu (Hanya di halaman Profile/Akun, tidak di halaman Lacak Pesanan khusus) */}
        {!trackingOnly && (
        <aside className="account-sidebar">
          <div className="account-sidebar-card">
            {/* User Profile Header Card */}
            <div className="account-profile-card">
              <div className="profile-avatar-wrap icon-avatar-circle">
                <User size={30} color="#E63985" />
              </div>
              <div className="profile-text-wrap">
                <h3 className="profile-name">{userName}</h3>
                <span className="profile-email">{userEmail}</span>
                <div className="profile-badge">
                  <Sparkles size={13} color="#E63985" />
                  <span>{currentUser?.role === 'admin' ? 'Admin Toko' : 'Anggota Knot & Bloom'}</span>
                </div>
              </div>
            </div>

            {/* Nav List (Tanpa menu Pesanan Saya karena sudah dipisahkan ke Lacak Pesanan) */}
            <ul className="account-nav-list">
              <li>
                <button
                  type="button"
                  className={`account-nav-item ${currentTab === 'dashboard' ? 'active' : ''}`}
                  onClick={() => {
                    setCurrentTab('dashboard');
                    setTrackingViewMode('list');
                  }}
                >
                  <User size={18} />
                  <span>Dashboard Profil</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`account-nav-item ${currentTab === 'chat' ? 'active' : ''}`}
                  onClick={() => {
                    if (!currentUser) {
                      const nav = onNavigate || _onNavigate;
                      if (nav) nav('login');
                      return;
                    }
                    setCurrentTab('chat');
                    setTrackingViewMode('list');
                  }}
                >
                  <MessageCircle size={18} />
                  <span>Chat dengan Admin</span>
                  {customerUnreadCount > 0 && (
                    <span className="nav-count-chip" style={{ background: '#FF86C1', color: '#fff' }}>
                      {customerUnreadCount}
                    </span>
                  )}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`account-nav-item ${currentTab === 'wishlist' ? 'active' : ''}`}
                  onClick={() => {
                    setCurrentTab('wishlist');
                    setTrackingViewMode('list');
                  }}
                >
                  <Heart size={18} />
                  <span>Wishlist</span>
                  <span className="nav-count-chip">{wishlistProducts.length}</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`account-nav-item ${currentTab === 'address' ? 'active' : ''}`}
                  onClick={() => {
                    setCurrentTab('address');
                    setTrackingViewMode('list');
                  }}
                >
                  <MapPin size={18} />
                  <span>Alamat Tersimpan</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className={`account-nav-item ${currentTab === 'settings' ? 'active' : ''}`}
                  onClick={() => {
                    setCurrentTab('settings');
                    setTrackingViewMode('list');
                  }}
                >
                  <Settings size={18} />
                  <span>Pengaturan Akun</span>
                </button>
              </li>
            </ul>

            {/* Logout Button */}
            {onLogout && (
              <div className="account-sidebar-footer">
                <button
                  type="button"
                  className="btn-account-logout-sidebar"
                  onClick={onLogout}
                  title="Keluar dari akun"
                >
                  <LogOut size={16} />
                  <span>Keluar Akun</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Switch to Admin Mode Card */}
          {currentUser?.role === 'admin' && onSwitchRole && (
            <div className="account-admin-card-cta">
              <div className="admin-cta-badge">👑 Akses Khusus Admin</div>
              <p>Kelola pesanan pelanggan dan pantau proses pengiriman toko.</p>
              <button
                type="button"
                className="btn-switch-admin-cta"
                onClick={() => onSwitchRole('admin')}
              >
                Masuk ke Panel Admin →
              </button>
            </div>
          )}
        </aside>
        )}

        {/* Right Main Content Panel */}
        <main className="account-main-content">
          {/* HALAMAN KHUSUS LACAK PESANAN (trackingOnly = true) */}
          {trackingOnly && (
            <div className="dashboard-tab-content fade-in">

              {/* ========================================================
                  HALAMAN 2: DETAIL TRACKING PESANAN
                  Tampil saat tombol "Lacak Pesanan" diklik
                  ======================================================== */}
              {trackingViewMode === 'detail' && selectedTrackingOrder && (() => {
                // VERIFIKASI KEAMANAN: Pastikan pesanan milik user yang sedang login!
                const orderOwnerId = selectedTrackingOrder.user_id || selectedTrackingOrder.userId;
                const isOwner = !orderOwnerId || orderOwnerId === loggedInUserId;

                // 1. Jika terdeteksi membuka pesanan milik orang lain -> ERROR 403
                if (!isOwner) {
                  return (
                    <div className="security-alert-card-403 fade-in">
                      <div className="security-icon-circle">
                        <ShieldAlert size={48} color="#DC2626" />
                      </div>
                      <h3>Akses Ditolak (Error 403 Forbidden)</h3>
                      <p>
                        Anda tidak memiliki izin untuk melihat detail pesanan ini.
                        Pesanan ini terdaftar atas akun customer lain demi menjaga privasi dan keamanan data pelanggan.
                      </p>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={handleBackToOrderList}
                      >
                        <ArrowLeft size={16} />
                        <span>Kembali ke Pesanan Saya</span>
                      </button>
                    </div>
                  );
                }

                const isSelectedOrderCancelled = isCancelledOrder(selectedTrackingOrder);
                const cancelledAtLabel = isSelectedOrderCancelled
                  ? formatCancellationDate(selectedTrackingOrder)
                  : '';

                // Riwayat timeline status dari order_status_history (hanya untuk pesanan non-batal)
                const orderTimelineHistory = isSelectedOrderCancelled
                  ? []
                  : Array.isArray(selectedTrackingOrder.history) && selectedTrackingOrder.history.length > 0
                  ? selectedTrackingOrder.history
                  : [
                    {
                      status: 'Dirajut',
                      keterangan: 'Pesanan COD berhasil dibuat. Tim Knot & Bloom mulai merajut pesananmu.',
                      created_at: selectedTrackingOrder.created_at || selectedTrackingOrder.date
                    },
                    ...(selectedTrackingOrder.status === 'Packing' || selectedTrackingOrder.status === 'Diantar' || selectedTrackingOrder.status === 'Selesai'
                      ? [{
                        status: 'Packing',
                        keterangan: 'Rajutan selesai! Pesanan dikemas rapi oleh tim Knot & Bloom dan siap diantar.',
                        created_at: selectedTrackingOrder.date
                      }]
                      : []),
                    ...(selectedTrackingOrder.status === 'Diantar' || selectedTrackingOrder.status === 'Selesai'
                      ? [{
                        status: 'Diantar',
                        keterangan: `Pesanan diantar langsung oleh tim Knot & Bloom.${selectedTrackingOrder.estimasi_antar ? ` Estimasi: ${selectedTrackingOrder.estimasi_antar}.` : ''
                          }${selectedTrackingOrder.pengantar ? ` Pengantar: ${selectedTrackingOrder.pengantar}.` : ''
                          }`,
                        created_at: selectedTrackingOrder.date
                      }]
                      : []),
                    ...(selectedTrackingOrder.status === 'Selesai'
                      ? [{
                        status: 'Selesai',
                        keterangan: 'Pesanan telah diterima pembeli dan pembayaran tunai (COD) telah dibayar lunas.',
                        created_at: selectedTrackingOrder.date
                      }]
                      : [])
                  ];

                return (
                  <div className="detail-tracking-view fade-in">
                    {/* Header Navigasi Detail Tracking */}
                    <div className="tracking-detail-nav-bar">
                      <button
                        type="button"
                        className="btn-back-to-orders"
                        onClick={handleBackToOrderList}
                      >
                        <ArrowLeft size={16} />
                        <span>Kembali ke Daftar Pesanan Saya</span>
                      </button>

                      <div className="detail-nav-status-group">
                        <span className="detail-nav-code">
                          No. Pesanan: <strong>#{selectedTrackingOrder.id}</strong>
                        </span>
                        <span
                          className={`order-status-badge ${selectedTrackingOrder.status === 'Dirajut'
                            ? 'status-processing'
                            : selectedTrackingOrder.status === 'Packing'
                              ? 'status-shipping'
                              : selectedTrackingOrder.status === 'Diantar'
                                ? 'status-shipping'
                                : selectedTrackingOrder.status === 'Selesai'
                                  ? 'status-completed'
                                  : selectedTrackingOrder.status === 'Dibatalkan'
                                    ? 'status-cancelled'
                                    : 'status-pending'
                            }`}
                        >
                          {selectedTrackingOrder.status}
                        </span>
                      </div>
                    </div>

                    {/* Pesanan Dibatalkan: JANGAN tampilkan stepper atau timeline, hanya kartu info */}
                    {isSelectedOrderCancelled ? (
                      <div
                        style={{
                          background: '#FEF2F2',
                          border: '1.5px solid #FECACA',
                          borderRadius: '16px',
                          padding: '22px 24px',
                          marginBottom: '20px',
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '14px'
                        }}
                      >
                        <XCircle size={28} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <h4 style={{ margin: 0, color: '#991B1B', fontSize: '1.08rem' }}>
                            Pesanan ini sudah dibatalkan
                          </h4>
                          {cancelledAtLabel && (
                            <p style={{ margin: 0, color: '#7F1D1D', fontSize: '0.86rem' }}>
                              Tanggal pembatalan: <strong>{cancelledAtLabel}</strong>
                            </p>
                          )}
                          {selectedTrackingOrder.alasan_batal && (
                            <p style={{ margin: 0, color: '#7F1D1D', fontSize: '0.9rem', lineHeight: 1.5 }}>
                              Alasan pembatalan: <strong>{selectedTrackingOrder.alasan_batal}</strong>
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Komponen Visual Stepper 4 Tahap: Dirajut, Packing, Diantar, Selesai */}
                        <OrderTrackingStepper
                          status={selectedTrackingOrder.status}
                          orderDate={selectedTrackingOrder.date}
                          orderId={selectedTrackingOrder.id}
                          customerAddress={selectedTrackingOrder.customer?.address}
                          customerName={selectedTrackingOrder.customer?.name}
                          estimasiAntar={selectedTrackingOrder.estimasi_antar}
                          pengantar={selectedTrackingOrder.pengantar}
                          alasanBatal={selectedTrackingOrder.alasan_batal}
                          total={selectedTrackingOrder.total}
                          paymentMethod={selectedTrackingOrder.paymentMethod}
                          paymentStatus={selectedTrackingOrder.paymentStatus}
                          onChatOrder={() => {
                            if (!currentUser) {
                              const nav = onNavigate || _onNavigate;
                              if (nav) nav('login');
                              return;
                            }
                            setSelectedOrderForChat(selectedTrackingOrder);
                            setCurrentTab('chat');
                            setTrackingViewMode('list');
                          }}
                          onScrollToReview={
                            selectedTrackingOrder.status === 'Selesai' && selectedTrackingOrder.dbId
                              ? () => {
                                const el = document.getElementById('order-review-section');
                                if (el) el.scrollIntoView({ behavior: 'smooth' });
                              }
                              : null
                          }
                        />

                        {/* Timeline Riwayat Status Berurutan (order_status_history) */}
                        <div className="order-history-timeline-card">
                          <div className="card-head-simple">
                            <Clock size={18} color="#FF86C1" />
                            <h5>Riwayat Perubahan Status Pesanan (Timeline Berurutan)</h5>
                          </div>

                          <div className="timeline-history-vertical-list">
                            {orderTimelineHistory.map((step, sIdx) => {
                              const isLast = sIdx === orderTimelineHistory.length - 1;
                              const formattedTime = step.created_at
                                ? (step.created_at.includes('WIB')
                                  ? step.created_at
                                  : new Date(step.created_at).toLocaleString('id-ID', {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  }) + ' WIB')
                                : 'Waktu Tercatat';

                              return (
                                <div key={step.id || sIdx} className="timeline-history-item-row">
                                  <div className="timeline-node-col">
                                    <div className="timeline-step-circle-done">
                                      <CheckCircle2 size={15} color="#FFFFFF" />
                                    </div>
                                    {!isLast && <div className="timeline-connecting-bar" />}
                                  </div>

                                  <div className="timeline-desc-col">
                                    <div className="timeline-time-meta">
                                      <Calendar size={13} color="#6B7280" />
                                      <span>{formattedTime}</span>
                                    </div>
                                    <h6 className="timeline-stage-title">{step.status}</h6>
                                    <p className="timeline-stage-desc">{step.keterangan}</p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Informasi Rincian Pesanan & Alamat Pengiriman */}
                    <div className="order-full-detail-grid">
                      {/* Rincian Produk Dipesan */}
                      <div className="detail-items-panel">
                        <h5>Rincian Produk Dipesan</h5>
                        <div className="detail-items-table">
                          {selectedTrackingOrder.items && selectedTrackingOrder.items.length > 0 ? (
                            selectedTrackingOrder.items.map((item, itemIdx) => (
                              <div key={itemIdx} className="detail-item-record">
                                <img
                                  src={getSafeProductImage(item.image, item.name)}
                                  alt={item.name}
                                  className="detail-item-img"
                                  onError={(e) => handleProductImageError(e, item.name, item.image)}
                                />
                                <div className="detail-item-text">
                                  <h6>{item.name}</h6>
                                  <span>{item.quantity} × {formatRupiah(item.price)}</span>
                                </div>
                                <div className="detail-item-subtotal">
                                  {formatRupiah(item.subtotal || item.price * item.quantity)}
                                </div>
                              </div>
                            ))
                          ) : (
                            <p>Produk Rajut Knot & Bloom</p>
                          )}
                        </div>

                        {/* Kalkulasi Total */}
                        <div className="detail-cost-calc">
                          <div className="calc-row">
                            <span>Subtotal Produk:</span>
                            <strong>{formatRupiah(selectedTrackingOrder.subtotal || (selectedTrackingOrder.total - (selectedTrackingOrder.shippingCost || 5000)))}</strong>
                          </div>
                          <div className="calc-row">
                            <span>Ongkos Kirim ({selectedTrackingOrder.shippingMethod || 'Reguler'}):</span>
                            <strong>{formatRupiah(selectedTrackingOrder.shippingCost || 5000)}</strong>
                          </div>
                          <div className="calc-row total-highlight">
                            <span>Total Pembayaran:</span>
                            <strong className="final-total">{formatRupiah(selectedTrackingOrder.total)}</strong>
                          </div>
                        </div>
                      </div>

                      {/* Informasi Alamat & Penerima */}
                      <div className="detail-shipping-panel">
                        <h5>Alamat Pengiriman & Kontak</h5>
                        <div className="shipping-info-box">
                          <div className="ship-meta-row">
                            <span className="ship-label">Nama Penerima:</span>
                            <strong className="ship-val">{selectedTrackingOrder.customer?.name || userName}</strong>
                          </div>
                          <div className="ship-meta-row">
                            <span className="ship-label">Nomor Telepon:</span>
                            <strong className="ship-val">{selectedTrackingOrder.customer?.phone || '0812-3456-7890'}</strong>
                          </div>
                          <div className="ship-meta-row">
                            <span className="ship-label">Alamat Lengkap:</span>
                            <p className="ship-address-val">
                              {selectedTrackingOrder.customer?.address || 'Palembang, Sumatera Selatan'}
                            </p>
                          </div>
                          <div className="ship-meta-row">
                            <span className="ship-label">Metode Pembayaran:</span>
                            <strong className="ship-val">{selectedTrackingOrder.paymentMethod || 'QRIS'}</strong>
                          </div>
                          {selectedTrackingOrder.notes && (
                            <div className="ship-meta-row notes-row">
                              <span className="ship-label">Catatan Pesanan:</span>
                              <p className="ship-notes-val">"{selectedTrackingOrder.notes}"</p>
                            </div>
                          )}
                        </div>

                        <div className="contact-store-help-card">
                          <MessageCircle size={20} color="#FF86C1" />
                          <div>
                            <h6>Butuh bantuan tentang pesanan ini?</h6>
                            <p>Tim perajin Knot & Bloom siap membantu menjawab pertanyaanmu seputar pesanan ini.</p>
                            <button
                              type="button"
                              className="btn-chat-store-outline"
                              onClick={() => {
                                if (!currentUser) {
                                  const nav = onNavigate || _onNavigate;
                                  if (nav) nav('login');
                                  return;
                                }
                                setSelectedOrderForChat(selectedTrackingOrder);
                                setCurrentTab('chat');
                                setTrackingViewMode('list');
                              }}
                            >
                              <MessageCircle size={15} />
                              <span>Tanya soal pesanan ini</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* FORM KIRIM ULASAN (Hanya tampil jika pesanan berstatus 'Selesai') */}
                    {selectedTrackingOrder.status === 'Selesai' && selectedTrackingOrder.dbId && (
                      <div id="order-review-section" className="order-review-section">
                        <div className="card-head-simple" style={{ marginBottom: '14px' }}>
                          <Star size={18} color="#FFB703" fill="#FFB703" />
                          <h5>Beri Ulasan Produk Pesanan Ini</h5>
                        </div>
                        <p style={{ fontSize: '0.88rem', color: '#6B7280', marginBottom: '16px' }}>
                          Bagikan pengalamanmu tentang produk rajut yang kamu terima (1 ulasan per produk per pesanan).
                        </p>

                        <div className="order-review-items-list">
                          {(selectedTrackingOrder.items || []).map((item, idx) => {
                            const productId = item.productId || item.id;
                            const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                            const canReview = typeof productId === 'string' && uuidRegex.test(productId);
                            const existingRev = canReview ? orderReviews[productId] : null;
                            const draft = reviewDrafts[productId] || { rating: 5, comment: '' };
                            const isSubmitting = submittingReviewKey === productId;

                            if (!canReview) return null;

                            return (
                              <div key={productId || idx} className="review-item-form-card">
                                <div className="review-item-form-head">
                                  <img
                                    src={getSafeProductImage(item.image, item.name)}
                                    alt={item.name}
                                    className="detail-item-img"
                                    onError={(e) => handleProductImageError(e, item.name, item.image)}
                                  />
                                  <div>
                                    <h6>{item.name}</h6>
                                    <span>{item.quantity} × {formatRupiah(item.price)}</span>
                                  </div>
                                </div>

                                {existingRev ? (
                                  <div className="review-submitted-box">
                                    <div className="review-submitted-badge">
                                      <CheckCircle2 size={15} color="#059669" />
                                      <span>Ulasan terkirim</span>
                                      <span className="submitted-stars-inline">
                                        {[...Array(5)].map((_, sIdx) => (
                                          <Star
                                            key={sIdx}
                                            size={14}
                                            fill={sIdx < Number(existingRev.rating) ? '#FFB703' : 'none'}
                                            color="#FFB703"
                                            strokeWidth={sIdx < Number(existingRev.rating) ? 0 : 1.5}
                                          />
                                        ))}
                                      </span>
                                    </div>
                                    <p className="review-submitted-comment">"{existingRev.comment}"</p>
                                  </div>
                                ) : (
                                  <form
                                    className="order-review-form"
                                    onSubmit={(e) => handleSubmitOrderReview(e, selectedTrackingOrder, item)}
                                  >
                                    <div className="star-picker-row">
                                      <span>Rating:</span>
                                      {[1, 2, 3, 4, 5].map((num) => (
                                        <button
                                          key={num}
                                          type="button"
                                          className="star-pick-btn"
                                          onClick={() => handleReviewDraftChange(productId, { rating: num })}
                                          title={`${num} bintang`}
                                        >
                                          <Star
                                            size={20}
                                            fill={num <= (draft.rating || 5) ? '#FFB703' : 'none'}
                                            color="#FFB703"
                                          />
                                        </button>
                                      ))}
                                      <span className="star-rating-val">({draft.rating || 5}/5)</span>
                                    </div>

                                    <textarea
                                      rows={2}
                                      className="order-review-textarea"
                                      placeholder="Tulis ulasanmu tentang kualitas, warna, atau pengemasan produk..."
                                      maxLength={1000}
                                      value={draft.comment || ''}
                                      onChange={(e) => handleReviewDraftChange(productId, { comment: e.target.value })}
                                      disabled={isSubmitting}
                                      required
                                    />

                                    <button
                                      type="submit"
                                      className="btn-primary btn-sm"
                                      disabled={isSubmitting || !(draft.comment || '').trim()}
                                    >
                                      {isSubmitting ? 'Mengirim Ulasan...' : 'Kirim Ulasan'}
                                    </button>
                                  </form>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* ========================================================
                  HALAMAN 1: DAFTAR "PESANAN SAYA" (ORDER LIST)
                  Daftar semua pesanan milik customer yang sedang login
                  ======================================================== */}
              {trackingViewMode === 'list' && (
                <div className="orders-section-card">
                  <div className="section-head-flex">
                    <div>
                      <h3>{trackingOnly ? 'Lacak Pesanan ♡' : 'Pesanan Saya ♡'}</h3>
                      <p className="meta-info-text">
                        {trackingOnly
                          ? 'Pantau status pengerjaan, pembayaran, dan pengantaran pesanan Anda secara real-time.'
                          : 'Daftar seluruh pesanan Anda diurutkan dari yang terbaru.'}
                      </p>
                    </div>
                    <div className="head-badge-right-group">
                      <span className="orders-count-badge">
                        {filteredOrders.length} dari{' '}
                        {statusFilter === 'dibatalkan' ? cancelledCount : nonCancelledOrders.length} Pesanan
                      </span>
                    </div>
                  </div>

                  {ordersError && (
                    <div
                      style={{
                        background: '#FEF2F2',
                        border: '1px solid #FECACA',
                        borderRadius: '12px',
                        padding: '12px 16px',
                        marginBottom: '16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        color: '#991B1B',
                        fontSize: '0.88rem'
                      }}
                    >
                      <span>Gagal memuat data pesanan: {ordersError}</span>
                      {onRetryOrders && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={onRetryOrders}
                        >
                          Coba Lagi
                        </button>
                      )}
                    </div>
                  )}

                  {/* Search & Filter Toolbar untuk Pelacakan Pesanan */}
                  <div className="tracking-toolbar-card">
                    <div className="tracking-search-box">
                      <Search size={18} className="search-input-icon" />
                      <input
                        type="text"
                        placeholder="Cari berdasarkan No. Pesanan (#KB...) atau nama produk..."
                        value={trackingSearch}
                        onChange={(e) => setTrackingSearch(e.target.value)}
                        className="tracking-search-input"
                      />
                      {trackingSearch && (
                        <button
                          type="button"
                          className="btn-clear-search"
                          onClick={() => setTrackingSearch('')}
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    {/* Filter Status Chips (Semua = pesanan aktif & selesai, TIDAK termasuk Dibatalkan) */}
                    <div className="tracking-filter-chips">
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('all')}
                      >
                        <span>Semua ({nonCancelledOrders.length})</span>
                      </button>
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'dirajut' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('dirajut')}
                      >
                        <span>Dirajut ({dirajutCount})</span>
                      </button>
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'packing' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('packing')}
                      >
                        <span>Packing ({packingCount})</span>
                      </button>
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'diantar' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('diantar')}
                      >
                        <span>Diantar ({diantarCount})</span>
                      </button>
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'selesai' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('selesai')}
                      >
                        <span>Selesai ({selesaiCount})</span>
                      </button>
                      <button
                        type="button"
                        className={`filter-chip ${statusFilter === 'dibatalkan' ? 'active' : ''}`}
                        onClick={() => setStatusFilter('dibatalkan')}
                      >
                        <span>Dibatalkan ({cancelledCount})</span>
                      </button>
                    </div>
                  </div>

                  {/* Orders Tracking Cards List */}
                  <div className="orders-tracking-cards-list">
                    {filteredOrders.length === 0 ? (
                      <div className="tracking-empty-box">
                        <ShoppingBag size={48} color="#FF86C1" style={{ margin: '0 auto 12px', opacity: 0.8 }} />
                        <h4>
                          {trackingSearch
                            ? 'Tidak Ada Pesanan yang Sesuai'
                            : statusFilter === 'dibatalkan'
                            ? 'Belum ada pesanan yang dibatalkan'
                            : statusFilter === 'dirajut'
                            ? 'Belum ada pesanan di tahap Dirajut'
                            : statusFilter === 'packing'
                            ? 'Belum ada pesanan di tahap Packing'
                            : statusFilter === 'diantar'
                            ? 'Belum ada pesanan yang sedang diantar'
                            : statusFilter === 'selesai'
                            ? 'Belum ada pesanan yang selesai'
                            : 'Belum Ada Pesanan'}
                        </h4>
                        <p>
                          {trackingSearch
                            ? `Tidak ditemukan pesanan dengan kata kunci "${trackingSearch}" pada filter ini.`
                            : statusFilter === 'dibatalkan'
                            ? 'Semua pesananmu yang dibatalkan akan tampil terpisah di sini.'
                            : statusFilter !== 'all'
                            ? 'Belum ada riwayat pesanan pada status yang dipilih.'
                            : 'Kamu belum memiliki riwayat pesanan. Yuk mulai belanja koleksi rajutan Knot & Bloom!'}
                        </p>
                        {trackingSearch ? (
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            onClick={() => setTrackingSearch('')}
                            style={{ marginTop: '12px' }}
                          >
                            Hapus Pencarian
                          </button>
                        ) : statusFilter === 'all' && nonCancelledOrders.length === 0 ? (
                          (onNavigate || _onNavigate) && (
                            <button
                              type="button"
                              className="btn-primary btn-sm"
                              onClick={() => (onNavigate || _onNavigate)('shop')}
                              style={{ marginTop: '12px' }}
                            >
                              Mulai Belanja Sekarang
                            </button>
                          )
                        ) : null}
                      </div>
                    ) : (
                      filteredOrders.map((order, idx) => {
                        const isExpanded = !!expandedOrderIds[order.id];
                        const isOrderCancelled = isCancelledOrder(order);
                        const reorderableItems = isOrderCancelled ? getReorderableProducts(order) : [];
                        return (
                          <div key={order.id || idx} className="customer-order-card fade-in">
                            {/* Order Card Head */}
                            <div className="order-card-meta-bar">
                              <div className="order-left-meta">
                                <span className="order-code-badge">
                                  No. Pesanan: <strong>#{order.id}</strong>
                                </span>
                                <span className="order-date-text">{order.date}</span>
                                {!isOrderCancelled && (
                                  <span className="order-payment-chip">
                                    Metode: <strong>{order.paymentMethod}</strong>
                                    {isMidtransOrder(order) && (
                                      <span
                                        style={{
                                          marginLeft: '6px',
                                          fontWeight: 700,
                                          color:
                                            order.paymentStatus === 'dibayar'
                                              ? '#059669'
                                              : order.paymentStatus === 'kadaluarsa' || order.paymentStatus === 'gagal'
                                              ? '#DC2626'
                                              : '#D97706'
                                        }}
                                      >
                                        •{' '}
                                        {order.paymentStatus === 'dibayar'
                                          ? 'Lunas'
                                          : order.paymentStatus === 'kadaluarsa'
                                          ? 'Kedaluwarsa'
                                          : order.paymentStatus === 'gagal'
                                          ? 'Gagal'
                                          : 'Menunggu Bayar'}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </div>

                              <div className="order-right-meta">
                                <span
                                  className={`order-status-badge ${order.status === 'Dirajut'
                                    ? 'status-processing'
                                    : order.status === 'Packing' || order.status === 'Diantar'
                                      ? 'status-shipping'
                                      : order.status === 'Selesai'
                                        ? 'status-completed'
                                        : isOrderCancelled
                                          ? 'status-cancelled'
                                          : 'status-pending'
                                    }`}
                                >
                                  {order.status}
                                </span>
                              </div>
                            </div>

                            {/* Ringkasan Produk & Total Belanja */}
                            <div className="order-card-summary-row">
                              <div className="order-items-snippet">
                                <strong>Rincian Produk: </strong>
                                <span>
                                  {order.itemsSummary ||
                                    (order.items &&
                                      order.items
                                        .map((i) => `${i.name} (x${i.quantity})`)
                                        .join(', '))}
                                </span>
                                {isOrderCancelled && (
                                  <p
                                    style={{
                                      margin: '6px 0 0',
                                      fontSize: '0.8rem',
                                      color: '#B91C1C'
                                    }}
                                  >
                                    Alasan pembatalan: {order.alasan_batal || 'Pesanan dibatalkan.'}
                                  </p>
                                )}
                              </div>

                              <div className="order-total-block">
                                <span className="total-label">Total Belanja:</span>
                                <strong className="total-val">{formatRupiah(order.total)}</strong>
                              </div>

                              <div className="order-card-actions">
                                {/* Tombol Bayar / Cek Status untuk pesanan Midtrans yang belum dibayar */}
                                {!isOrderCancelled &&
                                  isMidtransOrder(order) &&
                                  order.paymentStatus !== 'dibayar' && (
                                    <button
                                      type="button"
                                      className="btn-primary btn-sm"
                                      onClick={() => handleOpenOrCheckQris(order)}
                                      disabled={checkingQrisOrderId === order.id}
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                      title="Buka instruksi pembayaran Midtrans atau periksa status pembayaran"
                                    >
                                      {checkingQrisOrderId === order.id ? (
                                        <RefreshCw size={14} className="spin-icon" />
                                      ) : (
                                        <QrCode size={14} />
                                      )}
                                      <span>
                                        {checkingQrisOrderId === order.id ? 'Mengecek...' : 'Bayar / Cek Status'}
                                      </span>
                                    </button>
                                  )}

                                {/* Pesanan Dibatalkan: TIDAK ada tombol Lacak Pesanan */}
                                {!isOrderCancelled && (
                                  <button
                                    type="button"
                                    className="btn-open-detail-tracking-main"
                                    onClick={() => handleOpenTrackingDetail(order)}
                                    title="Buka rincian lengkap status & timeline pesanan"
                                  >
                                    <Package size={15} />
                                    <span>Lacak Pesanan →</span>
                                  </button>
                                )}

                                {isOrderCancelled && reorderableItems.length > 0 && (
                                  <button
                                    type="button"
                                    className="btn-primary btn-sm"
                                    onClick={() => handleReorderOrder(order)}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                    title="Masukkan kembali produk yang masih tersedia ke keranjang"
                                  >
                                    <RotateCcw size={14} />
                                    <span>Beli Lagi</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  className="btn-toggle-order-detail"
                                  onClick={() => toggleOrderExpand(order.id)}
                                >
                                  <span>{isExpanded ? 'Tutup Rincian' : 'Lihat Rincian'}</span>
                                  {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                                </button>
                              </div>
                            </div>

                            {/* Rincian Pesanan jika kartu dibuka */}
                            {isExpanded && (
                              <div className="order-expanded-details fade-in" style={{ marginTop: '16px' }}>
                                {isOrderCancelled && (
                                  <div
                                    style={{
                                      background: '#FEF2F2',
                                      border: '1px solid #FECACA',
                                      borderRadius: '10px',
                                      padding: '10px 14px',
                                      marginBottom: '12px',
                                      color: '#991B1B',
                                      fontSize: '0.84rem'
                                    }}
                                  >
                                    <strong>Pesanan ini sudah dibatalkan</strong>
                                    {formatCancellationDate(order) && (
                                      <span> • {formatCancellationDate(order)}</span>
                                    )}
                                    {order.alasan_batal && (
                                      <div style={{ marginTop: '4px' }}>
                                        Alasan: {order.alasan_batal}
                                      </div>
                                    )}
                                  </div>
                                )}

                                <h5 className="details-header-title">Barang yang Dipesan:</h5>
                                <div className="order-items-expanded-list">
                                  {order.items && order.items.length > 0 ? (
                                    order.items.map((item, itemIdx) => (
                                      <div key={itemIdx} className="order-expanded-item-row">
                                        <img
                                          src={getSafeProductImage(item.image, item.name)}
                                          alt={item.name}
                                          className="item-thumb-img"
                                          onError={(e) => handleProductImageError(e, item.name, item.image)}
                                        />
                                        <div className="item-expanded-info">
                                          <h6 className="item-expanded-name">{item.name}</h6>
                                          <span className="item-expanded-qty">
                                            Jumlah: {item.quantity} × {formatRupiah(item.price)}
                                          </span>
                                        </div>
                                        <div className="item-expanded-subtotal">
                                          {formatRupiah(item.subtotal || item.price * item.quantity)}
                                        </div>
                                      </div>
                                    ))
                                  ) : (
                                    <p className="no-items-text">Produk Rajutan Knot & Bloom</p>
                                  )}
                                </div>

                                <div className="order-expanded-meta-grid">
                                  <div className="expanded-meta-box">
                                    <h6>Alamat Tujuan:</h6>
                                    <p>{order.customer?.address || 'Palembang, Sumatera Selatan'}</p>
                                  </div>
                                  <div className="expanded-meta-box">
                                    <h6>Penerima & Kontak:</h6>
                                    <p>
                                      {order.customer?.name} ({order.customer?.phone})
                                    </p>
                                  </div>
                                  {order.notes && (
                                    <div className="expanded-meta-box full">
                                      <h6>Catatan Khusus:</h6>
                                      <p>"{order.notes}"</p>
                                    </div>
                                  )}
                                </div>

                                {!isOrderCancelled && (
                                  <div style={{ marginTop: '14px', textAlign: 'right' }}>
                                    <button
                                      type="button"
                                      className="btn-primary btn-sm"
                                      onClick={() => handleOpenTrackingDetail(order)}
                                    >
                                      <span>Buka Halaman Detail Tracking Lengkap →</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Preview Daftar Pesanan ditutup pada mode Profile karena sudah ada halaman Lacak Pesanan */}
              {!trackingOnly && (
                <></>
              )}
            </div>
          )}

          {/* TAB: PROFILE DASHBOARD (Hanya di halaman Profile /akun, tanpa daftar Pesanan Saya) */}
          {!trackingOnly && currentTab === 'dashboard' && (
            <div className="dashboard-tab-content fade-in">
              {/* Ringkasan Statistik Profil */}
              <div className="dashboard-stats-grid">
                <div className="stat-summary-card">
                  <div
                    className="stat-icon-wrap"
                    style={{ backgroundColor: '#FFE6F1', color: '#E63985' }}
                  >
                    <ShoppingBag size={22} />
                  </div>
                  <div>
                    <span className="stat-label">Total Pesanan</span>
                    <h3 className="stat-value">{nonCancelledOrders.length} Pesanan</h3>
                  </div>
                </div>

                <div className="stat-summary-card">
                  <div
                    className="stat-icon-wrap"
                    style={{ backgroundColor: '#EBF7FF', color: '#0284C7' }}
                  >
                    <Clock size={22} />
                  </div>
                  <div>
                    <span className="stat-label">Pesanan Aktif</span>
                    <h3 className="stat-value">{activeOrdersCount} Pesanan</h3>
                  </div>
                </div>

                <div className="stat-summary-card">
                  <div
                    className="stat-icon-wrap"
                    style={{ backgroundColor: '#FFF1F5', color: '#E11D48' }}
                  >
                    <Heart size={22} />
                  </div>
                  <div>
                    <span className="stat-label">Wishlist Tersimpan</span>
                    <h3 className="stat-value">{wishlistProducts.length} Produk</h3>
                  </div>
                </div>
              </div>

              {/* Informasi Akun Ringkas */}
              <div className="profile-overview-card">
                <div className="section-head-flex">
                  <div>
                    <h3>Informasi Profil Saya</h3>
                    <p className="meta-info-text">
                      Data akun yang otomatis dipakai saat checkout dan pengiriman pesanan.
                    </p>
                  </div>
                  {(onNavigate || _onNavigate) && (
                    <button
                      type="button"
                      className="btn-outline-pink btn-sm"
                      onClick={() => (onNavigate || _onNavigate)('account')}
                    >
                      <span>Lacak Pesanan →</span>
                    </button>
                  )}
                </div>

                <div className="profile-info-grid">
                  <div className="profile-info-item">
                    <span className="profile-info-label">Nama Lengkap</span>
                    <strong className="profile-info-val">{userName || '-'}</strong>
                  </div>
                  <div className="profile-info-item">
                    <span className="profile-info-label">Email Terdaftar</span>
                    <strong className="profile-info-val">{userEmail || '-'}</strong>
                  </div>
                  <div className="profile-info-item">
                    <span className="profile-info-label">Nomor WhatsApp</span>
                    <strong className="profile-info-val">{currentUser?.phone || 'Belum diatur'}</strong>
                  </div>
                  <div className="profile-info-item">
                    <span className="profile-info-label">Alamat Pengiriman Utama</span>
                    <strong className="profile-info-val">{currentUser?.address || 'Belum diatur'}</strong>
                  </div>
                </div>

                <div className="profile-quick-actions">
                  <button
                    type="button"
                    className="profile-shortcut-pill"
                    onClick={() => setCurrentTab('address')}
                  >
                    <MapPin size={14} />
                    <span>Lihat Alamat Tersimpan</span>
                  </button>
                  <button
                    type="button"
                    className="profile-shortcut-pill"
                    onClick={() => setCurrentTab('settings')}
                  >
                    <Settings size={14} />
                    <span>Pengaturan Akun</span>
                  </button>
                  <button
                    type="button"
                    className="profile-shortcut-pill"
                    onClick={() => setCurrentTab('chat')}
                  >
                    <MessageCircle size={14} />
                    <span>Chat Studio Admin</span>
                  </button>
                </div>
              </div>

              {/* Wishlist Preview below Profile Overview */}
              <div className="wishlist-section-card" style={{ marginTop: '24px' }}>
                <div className="section-head-flex">
                  <div>
                    <h3>Wishlist Favorit Kamu</h3>
                    <p className="meta-info-text">Koleksi rajutan favorit yang kamu simpan.</p>
                  </div>
                  <button
                    type="button"
                    className="view-all-link-btn"
                    onClick={() => setCurrentTab('wishlist')}
                  >
                    <span>Lihat Semua ({wishlistProducts.length})</span>
                    <ChevronRight size={16} />
                  </button>
                </div>

                {wishlistProducts.length === 0 ? (
                  <div className="empty-box-inline">
                    <p>Belum ada produk favorit di wishlist kamu.</p>
                  </div>
                ) : (
                  <div className="wishlist-preview-grid">
                    {wishlistProducts.slice(0, 3).map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        onSelectProduct={onSelectProduct}
                        onAddToCart={onAddToCart}
                        isWishlisted={true}
                        onToggleWishlist={onToggleWishlist}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: WISHLIST */}
          {currentTab === 'wishlist' && (
            <div className="wishlist-tab-content fade-in">
              <div className="wishlist-section-card">
                <div className="section-head-flex">
                  <div>
                    <h3>Wishlist Saya</h3>
                    <p className="meta-info-text">
                      Produk rajut favorit yang kamu simpan untuk dibeli nanti
                    </p>
                  </div>
                  <span className="orders-count-badge">{wishlistProducts.length} Produk</span>
                </div>

                {wishlistProducts.length === 0 ? (
                  <div className="wishlist-empty-full">
                    <Heart size={48} color="#FF86C1" />
                    <h4>Wishlist Kamu Masih Kosong</h4>
                    <p>Jelajahi koleksi rajutan kami dan tekan tombol hati untuk menyimpannya.</p>
                  </div>
                ) : (
                  <div className="products-grid">
                    {wishlistProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        onSelectProduct={onSelectProduct}
                        onAddToCart={onAddToCart}
                        isWishlisted={true}
                        onToggleWishlist={onToggleWishlist}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: ADDRESS */}
          {!trackingOnly && currentTab === 'address' && (
            <div className="address-tab-content fade-in">
              <div className="saved-address-card">
                <div className="section-head-flex">
                  <div>
                    <h3>Alamat Tersimpan</h3>
                    <p className="meta-info-text">Alamat utama yang otomatis digunakan saat checkout.</p>
                  </div>
                  <span className="address-badge-main">Alamat Utama</span>
                </div>
                {currentUser?.address ? (
                  <>
                    <h4>{userName || 'Alamat Pengiriman'}</h4>
                    <p>{currentUser.address}</p>
                    {currentUser.phone && (
                      <span className="address-phone-txt">Nomor WhatsApp: {currentUser.phone}</span>
                    )}
                  </>
                ) : (
                  <>
                    <h4>Belum Ada Alamat Tersimpan</h4>
                    <p>Alamat pengiriman dapat diisi saat kamu melakukan checkout pesanan.</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB: SETTINGS */}
          {!trackingOnly && currentTab === 'settings' && (
            <div className="settings-tab-content fade-in">
              <div className="settings-form-box">
                <div className="section-head-flex">
                  <div>
                    <h3>Informasi Profil &amp; Akun</h3>
                    <p className="meta-info-text">Rincian identitas akun Knot &amp; Bloom milikmu.</p>
                  </div>
                </div>
                <div className="input-group">
                  <label>Nama Lengkap</label>
                  <input type="text" value={userName} readOnly />
                </div>
                <div className="input-group">
                  <label>Alamat Email</label>
                  <input type="email" value={userEmail} readOnly />
                </div>
                <div className="input-group">
                  <label>Nomor Telepon (WhatsApp)</label>
                  <input type="tel" value={currentUser?.phone || ''} placeholder="Belum diisi" readOnly />
                </div>
              </div>
            </div>
          )}

          {/* TAB: CHAT ADMIN TOKO */}
          {!trackingOnly && currentTab === 'chat' && (
            <div className="account-chat-tab-content fade-in">
              <CustomerAdminChat
                currentUser={currentUser}
                orders={userOrders}
                onNavigate={onNavigate || _onNavigate}
                showToast={showToast}
                attachedOrder={selectedOrderForChat}
                onClearAttachedOrder={() => setSelectedOrderForChat(null)}
              />
            </div>
          )}
        </main>
      </div>
      {/* Modal QRIS untuk pesanan QRIS yang dibuka ulang */}
      <QrisPaymentModal
        isOpen={isQrisModalOpen}
        qrisData={qrisModalData}
        showToast={showToast}
        onPaymentPaid={() => {
          if (onRetryOrders) onRetryOrders();
        }}
        onDoneNavigate={() => {
          setIsQrisModalOpen(false);
          if (onRetryOrders) onRetryOrders();
        }}
        onClose={() => {
          setIsQrisModalOpen(false);
        }}
      />
    </div>
  );
}

import React, { useState, useEffect, useRef } from 'react';
import Navbar from './components/Navbar';
import AdminNavbar from './components/AdminNavbar';
import Footer from './components/Footer';
import CartDrawer from './components/CartDrawer';
import CustomOrderModal from './components/CustomOrderModal';
import GiftChatbot from './components/GiftChatbot';

import HomePage from './views/HomePage';
import ShopPage from './views/ShopPage';
import ProductDetailPage from './views/ProductDetailPage';
import CheckoutPage from './views/CheckoutPage';
import MyAccountPage from './views/MyAccountPage';
import AboutPage from './views/AboutPage';
import AdminPortalPage from './views/AdminPortalPage';
import LoginPage from './views/LoginPage';

import {
  fetchProducts,
  fetchAdminProducts,
  createProduct,
  updateProduct,
  deleteProduct
} from './services/productService';
import { fetchOrders, updateOrderStatusOnServer, subscribeToOrders } from './services/orderService';
import { fetchAllReviews } from './services/reviewService';
import { supabase } from './lib/supabase';
import {
  clearLegacyAuthStorage,
  getInitialSessionUser,
  resolveUserProfileFromSession,
  logoutUser
} from './services/authService';
import {
  parseRouteFromPath,
  viewToPath,
  getLogicalParentRoute,
  getPageBackBarTitle
} from './utils/router';
import { CheckCircle2, ArrowLeft } from 'lucide-react';
import './App.css';

// Filter untuk membuang otomatis sisa item produk yang sudah tidak tersedia dari localStorage
const isRemovedLegacyItem = (item) => {
  if (!item || typeof item !== 'object') return false;
  const id = String(item.id || '').toLowerCase();
  const cat = String(item.category || '').toLowerCase().trim();
  const slug = String(item.slug || '').toLowerCase();
  const name = String(item.name || '').toLowerCase();
  return (
    Boolean(item.isCustomKit) ||
    id.startsWith('custom-kit-') ||
    cat === 'diy-kit' ||
    cat === 'diykit' ||
    cat === 'amigurumi' ||
    slug.includes('diy-kit') ||
    slug.includes('diy-crochet') ||
    name.includes('diy kit') ||
    name.includes('diy crochet')
  );
};

export default function App() {
  // ── AUTH STATE (Default selalu guest = null, role diturunkan hanya dari sesi Supabase asli) ──
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true); // cegah kedipan guest -> login sebelum getSession selesai
  // Mode preview toko khusus admin (TIDAK mengubah role asli, tidak dipakai oleh guest/customer)
  const [adminStorePreview, setAdminStorePreview] = useState(false);

  // Role asli: null untuk guest, 'customer' atau 'admin' untuk user yang login
  const userRole = currentUser ? currentUser.role : null;
  const isAdminMode = userRole === 'admin' && !adminStorePreview;

  // Simpan halaman tujuan jika guest mencoba akses halaman wajib login
  const pendingViewRef = useRef(null);
  const lastNavigatedUserIdRef = useRef(null);

  // ── URL ROUTING & MODAL BACK-BUTTON STACK ────────────────────────────
  const initialRoute = useRef(null);
  if (!initialRoute.current) {
    const parsed = parseRouteFromPath(window.location.pathname);
    if (parsed.legacyRedirect) {
      try {
        window.history.replaceState({ kbIdx: 0, view: parsed.view, productParam: null, orderParam: null, modal: null }, '', parsed.legacyRedirect);
      } catch {}
    }
    initialRoute.current = parsed;
  }

  const [currentView, setCurrentView] = useState(initialRoute.current.view);
  const [routeProductParam, setRouteProductParam] = useState(initialRoute.current.productParam);
  const [routeOrderParam, setRouteOrderParam] = useState(initialRoute.current.orderParam);
  const [selectedProduct, setSelectedProduct] = useState(null);

  // Satu sumber untuk overlay/modal aktif agar tombol Back HP menutup modal lebih dulu
  const [activeModal, setActiveModal] = useState(null); // null | 'menu' | 'cart' | 'custom-order' | 'chatbot'
  const activeModalRef = useRef(null);
  const historyIdxRef = useRef(
    typeof window.history.state?.kbIdx === 'number' ? window.history.state.kbIdx : 0
  );
  const scrollPositionsRef = useRef(new Map());

  useEffect(() => {
    activeModalRef.current = activeModal;
  }, [activeModal]);

  const isMobileMenuOpen = activeModal === 'menu';
  const isCartOpen = activeModal === 'cart';
  const isCustomOrderOpen = activeModal === 'custom-order';
  const isChatbotOpen = activeModal === 'chatbot';

  const openModal = (modalName) => {
    if (activeModalRef.current === modalName) return;
    setActiveModal(modalName);
    activeModalRef.current = modalName;
    try {
      const baseState = window.history.state || {
        kbIdx: historyIdxRef.current,
        view: currentView,
        productParam: routeProductParam,
        orderParam: routeOrderParam
      };
      window.history.pushState({ ...baseState, modal: modalName }, '', window.location.pathname);
    } catch {}
  };

  const closeModal = () => {
    if (!activeModalRef.current) return;
    setActiveModal(null);
    activeModalRef.current = null;
    try {
      if (window.history.state?.modal) {
        window.history.back();
      }
    } catch {}
  };

  const navigateTo = (viewId, { categoryId = null, product = null, orderId = null, replace = false } = {}) => {
    const safeView = viewId === 'diy-kit' ? 'shop' : viewId;
    const safeCategory =
      categoryId === 'diy-kit' || categoryId === 'alat-benang' || categoryId === 'amigurumi'
        ? 'all'
        : categoryId;
    if (safeCategory && safeCategory !== 'all') {
      setSelectedCategory(safeCategory);
    }

    const nextProductParam =
      safeView === 'product-detail'
        ? product?.slug || product?.id || routeProductParam || null
        : null;
    const nextOrderParam = safeView === 'account' ? orderId || null : null;

    if (product) {
      setSelectedProduct(product);
    }

    // Simpan posisi scroll halaman saat ini sebelum berpindah
    scrollPositionsRef.current.set(historyIdxRef.current, window.scrollY || 0);

    const targetPath = viewToPath(safeView, {
      product,
      productParam: nextProductParam,
      orderId: nextOrderParam
    });

    const hadModal = Boolean(activeModalRef.current || window.history.state?.modal);
    if (activeModalRef.current) {
      setActiveModal(null);
      activeModalRef.current = null;
    }

    try {
      if (replace || hadModal) {
        const nextIdx = hadModal && !replace ? historyIdxRef.current + 1 : historyIdxRef.current;
        historyIdxRef.current = nextIdx;
        window.history.replaceState(
          { kbIdx: nextIdx, view: safeView, productParam: nextProductParam, orderParam: nextOrderParam, modal: null },
          '',
          targetPath
        );
      } else if (window.location.pathname !== targetPath || currentView !== safeView) {
        const nextIdx = historyIdxRef.current + 1;
        historyIdxRef.current = nextIdx;
        window.history.pushState(
          { kbIdx: nextIdx, view: safeView, productParam: nextProductParam, orderParam: nextOrderParam, modal: null },
          '',
          targetPath
        );
      }
    } catch {}

    setCurrentView(safeView);
    setRouteProductParam(nextProductParam);
    setRouteOrderParam(nextOrderParam);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigateAfterLogin = (userProfile) => {
    if (!userProfile) return;
    const targetView = pendingViewRef.current;
    pendingViewRef.current = null;
    lastNavigatedUserIdRef.current = userProfile.id;

    if (userProfile.role === 'admin') {
      setAdminStorePreview(false);
      navigateTo('admin', { replace: true });
      return;
    }

    setAdminStorePreview(false);
    if (targetView && targetView !== 'admin' && targetView !== 'login') {
      navigateTo(targetView, { replace: true });
    } else {
      navigateTo('home', { replace: true });
    }
  };

  // Cek sesi Supabase sekali lewat getSession(), lalu sinkronkan via onAuthStateChange
  useEffect(() => {
    let isMounted = true;

    // Inisialisasi state history awal
    try {
      if (!window.history.state || typeof window.history.state.kbIdx !== 'number') {
        window.history.replaceState(
          {
            kbIdx: 0,
            view: initialRoute.current.view,
            productParam: initialRoute.current.productParam,
            orderParam: initialRoute.current.orderParam,
            modal: null
          },
          '',
          window.location.pathname
        );
      }
    } catch {}

    // Bersihkan key auth/role lama buatan aplikasi tanpa menyentuh key sesi Supabase (sb-*-auth-token)
    clearLegacyAuthStorage();

    getInitialSessionUser()
      .then((userProfile) => {
        if (!isMounted) return;
        setCurrentUser(userProfile);
        if (userProfile?.role === 'admin') {
          lastNavigatedUserIdRef.current = userProfile.id;
          setAdminStorePreview(false);
          const cur = parseRouteFromPath(window.location.pathname).view;
          if (cur === 'home' || cur === 'login' || cur === 'account') {
            navigateTo('admin', { replace: true });
          }
        }
      })
      .finally(() => {
        if (isMounted) setAuthLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;

      if (event === 'SIGNED_OUT') {
        lastNavigatedUserIdRef.current = null;
        pendingViewRef.current = null;
        setCurrentUser(null);
        setAdminStorePreview(false);
        setOrders([]);
        setOrdersError(null);
        navigateTo('home', { replace: true });
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        // Defer query Supabase di luar callback onAuthStateChange agar tidak terjadi auth-lock deadlock
        setTimeout(async () => {
          if (!isMounted) return;
          const userProfile = await resolveUserProfileFromSession(session);
          if (!isMounted) return;
          setCurrentUser(userProfile);

          if (event === 'SIGNED_IN' && userProfile && lastNavigatedUserIdRef.current !== userProfile.id) {
            navigateAfterLogin(userProfile);
          }
        }, 0);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // ── PRODUK & ULASAN (Satu sumber saja: Supabase) ──────────────────────
  const [products, setProducts] = useState([]);
  const [adminProducts, setAdminProducts] = useState([]);
  const [reviews, setReviews] = useState([]);

  const refreshAllProducts = async (includeAdmin = userRole === 'admin') => {
    const tasks = [fetchProducts()];
    if (includeAdmin) {
      tasks.push(fetchAdminProducts());
    }
    const [loadedPublic, loadedAdmin] = await Promise.all(tasks);
    if (Array.isArray(loadedPublic)) setProducts(loadedPublic);
    if (includeAdmin && Array.isArray(loadedAdmin)) setAdminProducts(loadedAdmin);
  };

  const refreshProductsAndReviews = async () => {
    try {
      const [loadedProducts, loadedReviews] = await Promise.all([
        fetchProducts(),
        fetchAllReviews(10)
      ]);
      if (Array.isArray(loadedProducts)) setProducts(loadedProducts);
      if (Array.isArray(loadedReviews)) setReviews(loadedReviews);
      if (userRole === 'admin') {
        const loadedAdmin = await fetchAdminProducts();
        if (Array.isArray(loadedAdmin)) setAdminProducts(loadedAdmin);
      }
    } catch (err) {
      console.error('[App] Gagal memuat ulang produk & ulasan:', err);
    }
  };

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      fetchProducts().catch((err) => {
        console.error('[App] Gagal memuat katalog produk:', err);
        return [];
      }),
      fetchAllReviews(10).catch((err) => {
        console.error('[App] Gagal memuat ulasan:', err);
        return [];
      })
    ]).then(([loadedProducts, loadedReviews]) => {
      if (!isMounted) return;
      if (Array.isArray(loadedProducts)) setProducts(loadedProducts);
      if (Array.isArray(loadedReviews)) setReviews(loadedReviews);
    });
    return () => { isMounted = false; };
  }, []);

  // Muat seluruh produk (termasuk is_active = false & semua varian) khusus saat role admin aktif & segarkan diam-diam di latar belakang
  useEffect(() => {
    if (authLoading || userRole !== 'admin') {
      setAdminProducts([]);
      return;
    }
    let isMounted = true;
    let isFetchingProducts = false;

    const loadAdminProducts = async ({ notifyOnError = false } = {}) => {
      if (isFetchingProducts) return;
      isFetchingProducts = true;
      try {
        const loaded = await fetchAdminProducts();
        if (isMounted && Array.isArray(loaded)) {
          setAdminProducts(loaded);
        }
      } catch (err) {
        console.error('[App] Gagal memuat katalog admin dari Supabase:', err);
        if (notifyOnError && isMounted) {
          showToast(`Gagal memuat katalog produk: ${err.message || 'Periksa RLS Supabase.'}`);
        }
      } finally {
        isFetchingProducts = false;
      }
    };

    const handleBackgroundSync = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadAdminProducts({ notifyOnError: false });
      }
    };

    loadAdminProducts({ notifyOnError: true });
    const intervalId = setInterval(() => loadAdminProducts({ notifyOnError: false }), 15000);
    window.addEventListener('focus', handleBackgroundSync);
    window.addEventListener('online', handleBackgroundSync);
    document.addEventListener('visibilitychange', handleBackgroundSync);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      window.removeEventListener('focus', handleBackgroundSync);
      window.removeEventListener('online', handleBackgroundSync);
      document.removeEventListener('visibilitychange', handleBackgroundSync);
    };
  }, [authLoading, userRole]);

  // ── PESANAN (Hanya dimuat langsung dari Supabase untuk pengguna yang login) ──
  const [orders, setOrders] = useState([]);
  const [ordersError, setOrdersError] = useState(null);

  useEffect(() => {
    if (authLoading || !currentUser) {
      setOrders([]);
      setOrdersError(null);
      return;
    }

    let isMounted = true;
    let isFetchingOrders = false;
    const loadFreshOrders = async () => {
      if (isFetchingOrders) return;
      isFetchingOrders = true;
      try {
        const loaded = await fetchOrders();
        if (isMounted && Array.isArray(loaded)) {
          setOrders(loaded);
          setOrdersError(null);
        }
      } catch (err) {
        console.error('[App] Gagal memuat pesanan dari Supabase:', err);
        if (isMounted) {
          setOrdersError(err?.message || 'Gagal memuat data pesanan dari server.');
        }
      } finally {
        isFetchingOrders = false;
      }
    };

    const handleBackgroundOrderSync = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        loadFreshOrders();
      }
    };

    loadFreshOrders();
    const unsubscribe = subscribeToOrders((fresh) => {
      if (isMounted && Array.isArray(fresh)) {
        setOrders(fresh);
        setOrdersError(null);
      }
    });
    const intervalId = setInterval(loadFreshOrders, 4000); // poll otomatis di latar belakang tiap 4 detik
    window.addEventListener('focus', handleBackgroundOrderSync);
    window.addEventListener('online', handleBackgroundOrderSync);
    document.addEventListener('visibilitychange', handleBackgroundOrderSync);

    return () => {
      isMounted = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      clearInterval(intervalId);
      window.removeEventListener('focus', handleBackgroundOrderSync);
      window.removeEventListener('online', handleBackgroundOrderSync);
      document.removeEventListener('visibilitychange', handleBackgroundOrderSync);
    };
  }, [authLoading, currentUser?.id]);

  // ── NAVIGASI POPSTATE (Back/Forward Browser & Tombol Back HP) ────────
  useEffect(() => {
    const handlePopState = (event) => {
      const state = event.state || {};

      // Jika state memiliki modal, buka modal tersebut
      if (state.modal) {
        setActiveModal(state.modal);
        activeModalRef.current = state.modal;
        return;
      }

      // Jika sebelumnya modal sedang terbuka, tutup modal terlebih dulu tanpa pindah halaman
      if (activeModalRef.current) {
        setActiveModal(null);
        activeModalRef.current = null;
        const parsedNow = parseRouteFromPath(window.location.pathname);
        if (
          parsedNow.view === currentView &&
          parsedNow.productParam === routeProductParam &&
          parsedNow.orderParam === routeOrderParam
        ) {
          return;
        }
      }

      const parsed = parseRouteFromPath(window.location.pathname);
      if (parsed.legacyRedirect) {
        try {
          window.history.replaceState({ kbIdx: state.kbIdx ?? 0, view: parsed.view, modal: null }, '', parsed.legacyRedirect);
        } catch {}
      }

      const nextIdx = typeof state.kbIdx === 'number' ? state.kbIdx : 0;
      historyIdxRef.current = nextIdx;
      setCurrentView(parsed.view);
      setRouteProductParam(parsed.productParam);
      setRouteOrderParam(parsed.orderParam);

      // Pulihkan posisi scroll saat kembali ke halaman sebelumnya
      const savedY = scrollPositionsRef.current.get(nextIdx) ?? 0;
      requestAnimationFrame(() => {
        window.scrollTo(0, savedY);
      });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentView, routeProductParam, routeOrderParam]);

  useEffect(() => {
    if (products.length > 0) {
      setSelectedProduct((prev) => {
        if (routeProductParam) {
          const byParam = products.find(
            (p) =>
              String(p.slug || '').toLowerCase() === String(routeProductParam).toLowerCase() ||
              String(p.id) === String(routeProductParam)
          );
          if (byParam) return byParam;
        }
        if (!prev) return products[0];
        return products.find((p) => p.id === prev.id || p.slug === prev.slug) || products[0];
      });

      // Bersihkan wishlist dari produk yang sudah tidak tersedia di katalog aktif
      const activeProductIds = new Set(products.map((p) => p.id));
      setWishlist((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        const cleaned = prev.filter((id) => activeProductIds.has(id));
        return cleaned.length !== prev.length ? cleaned : prev;
      });

      // Sinkronkan harga, gambar, status aktif, dan varian item non-custom di keranjang dengan data terbaru Supabase
      setCartItems((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        let changed = false;
        const synced = [];
        for (const item of prev) {
          if (isRemovedLegacyItem(item)) {
            changed = true;
            continue;
          }
          if (item.isCustom) {
            synced.push(item);
            continue;
          }
          const dbProd = products.find((p) => p.id === item.id || (item.slug && p.slug === item.slug));
          // Produk yang dinonaktifkan (is_active = false) atau dihapus tidak boleh tersisa di keranjang
          if (!dbProd || dbProd.is_active === false) {
            changed = true;
            continue;
          }
          // Jika produk punya varian, pastikan varian terpilih masih aktif dan stok > 0
          const activeVars = Array.isArray(dbProd.variants)
            ? dbProd.variants.filter((v) => v.is_active !== false)
            : [];
          if (activeVars.length > 0 && item.selectedColor) {
            const matchedVar = activeVars.find(
              (v) =>
                (item.variant_id && v.id === item.variant_id) ||
                (item.selectedColor?.id && v.id === item.selectedColor.id) ||
                v.name === item.selectedColor?.name
            );
            if (!matchedVar || matchedVar.is_active === false || (Number(matchedVar.stock) || 0) <= 0) {
              changed = true;
              continue;
            }
          }

          const dbPrice = Number(dbProd.price) || 0;
          const nextImage = item.image && item.image.startsWith('http') ? item.image : dbProd.image;
          if (item.price !== dbPrice || item.name !== dbProd.name || item.image !== nextImage) {
            changed = true;
            synced.push({
              ...item,
              name: dbProd.name,
              price: dbPrice,
              originalPrice: dbProd.originalPrice,
              image: nextImage || dbProd.image
            });
          } else {
            synced.push(item);
          }
        }
        return changed ? synced : prev;
      });
    }
  }, [products, routeProductParam]);

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // ── PROTEKSI HALAMAN ─────────────────────────────────────────────────
  // Halaman yang butuh login
  const PROTECTED_VIEWS = ['checkout', 'account', 'account-profile', 'account-wishlist', 'account-chat'];
  const ADMIN_ONLY_VIEWS = ['admin'];

  useEffect(() => {
    if (authLoading) return; // tunggu getSession selesai dicek

    // Admin yang membuka /lacak-pesanan atau halaman Akun diarahkan ke Panel Admin
    if (
      currentUser?.role === 'admin' &&
      (currentView === 'account' || currentView === 'account-profile' || window.location.pathname === '/lacak-pesanan')
    ) {
      setAdminStorePreview(false);
      navigateTo('admin', { replace: true });
      showToast('👑 Halaman Lacak Pesanan hanya untuk pembeli. Dialihkan ke Panel Admin.');
      return;
    }

    // Halaman wajib login untuk guest -> simpan tujuan lalu arahkan ke Login
    if (PROTECTED_VIEWS.includes(currentView) && !currentUser) {
      pendingViewRef.current = currentView;
      showToast('⚠️ Silakan login terlebih dahulu untuk mengakses halaman ini.');
      navigateTo('login', { replace: true });
      return;
    }

    // Panel Admin hanya untuk role admin
    if (ADMIN_ONLY_VIEWS.includes(currentView)) {
      if (!currentUser) {
        pendingViewRef.current = 'admin';
        showToast('⚠️ Silakan login sebagai Admin untuk membuka Panel Admin.');
        navigateTo('login', { replace: true });
        return;
      }
      if (currentUser.role !== 'admin') {
        showToast('⛔ Halaman Admin hanya untuk Admin Toko.');
        navigateTo('home', { replace: true });
        return;
      }
    }
  }, [currentView, currentUser, authLoading]);

  // ── KERANJANG ─────────────────────────────────────────────────────────
  const [cartItems, setCartItems] = useState(() => {
    try {
      const saved = localStorage.getItem('kb_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((item) => !isRemovedLegacyItem(item));
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try { localStorage.setItem('kb_cart', JSON.stringify(cartItems)); } catch {}
  }, [cartItems]);

  // ── WISHLIST ──────────────────────────────────────────────────────────
  const [wishlist, setWishlist] = useState(() => {
    try {
      const saved = localStorage.getItem('kb_wishlist');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((id) => !String(id || '').toLowerCase().startsWith('custom-kit-'));
        }
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    try { localStorage.setItem('kb_wishlist', JSON.stringify(wishlist)); } catch {}
  }, [wishlist]);

  // ── MODALS & TOAST ────────────────────────────────────────────────────
  const [activeOrderForChat, setActiveOrderForChat] = useState(null);
  const [toasts, setToasts] = useState([]);

  const showToast = (message) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  };

  // ── LOGIN / LOGOUT HANDLERS ───────────────────────────────────────────
  // Khusus admin asli untuk beralih tampilan antara Panel Admin dan preview Toko Pembeli
  const handleSwitchRole = (targetMode) => {
    if (currentUser?.role !== 'admin') {
      showToast('⛔ Fitur ini hanya tersedia untuk Admin Toko.');
      return;
    }

    if (targetMode === 'admin') {
      setAdminStorePreview(false);
      navigateTo('admin');
    } else {
      setAdminStorePreview(true);
      if (currentView === 'admin') navigateTo('home');
    }
  };

  const handleLoginSuccess = (userProfile) => {
    if (!userProfile) return;
    setCurrentUser(userProfile);
    navigateAfterLogin(userProfile);
  };

  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch (e) {
      console.warn('Logout error:', e.message);
    }
    lastNavigatedUserIdRef.current = null;
    pendingViewRef.current = null;
    setCurrentUser(null);
    setAdminStorePreview(false);
    setOrders([]);
    setOrdersError(null);
    navigateTo('home', { replace: true });
    showToast('Anda telah keluar dari akun.');
  };

  // Product Management Handlers (Admin - Langsung ke Supabase & muat ulang dari DB)
  const handleAddProduct = async (newProductPayload) => {
    const created = await createProduct(newProductPayload);
    await refreshAllProducts(true);
    return created;
  };

  const handleUpdateProduct = async (productId, updatedProductPayload) => {
    const updated = await updateProduct(productId, updatedProductPayload);
    await refreshAllProducts(true);
    return updated;
  };

  const handleDeleteProduct = async (productId) => {
    const result = await deleteProduct(productId);
    await refreshAllProducts(true);
    return result;
  };

  // Order Management Handlers (Admin - Server/RPC Validated & Supabase Synchronized)
  const handleUpdateOrderStatus = async (orderId, newStatus, options = {}) => {
    const normalizedOptions =
      typeof options === 'object' && options !== null
        ? options
        : {};

    // 1. Validasi & simpan via Server / RPC transaksional terlebih dahulu (jangan lompati urutan)
    const result = await updateOrderStatusOnServer(orderId, newStatus, normalizedOptions);
    if (!result || !result.success) {
      const errMsg = result?.message || 'Gagal memperbarui status pesanan.';
      showToast(`❌ ${errMsg}`);
      return { success: false, message: errMsg };
    }

    const updatedServerOrder = result.order || null;

    // 2. Update state lokal setelah server menyetujui
    setOrders((prev) => {
      const updated = prev.map((o) => {
        if (o.id === orderId || o.dbId === orderId) {
          const patch = {
            ...o,
            status: newStatus,
          };
          if (newStatus === 'Diantar') {
            patch.estimasi_antar = updatedServerOrder?.estimasi_antar ?? normalizedOptions.estimasiAntar ?? o.estimasi_antar;
            patch.pengantar = updatedServerOrder?.pengantar ?? normalizedOptions.pengantar ?? o.pengantar;
          }
          if (newStatus === 'Dibatalkan') {
            patch.alasan_batal = updatedServerOrder?.alasan_batal ?? normalizedOptions.alasanBatal ?? o.alasan_batal;
          }
          if (newStatus === 'Selesai') {
            patch.paymentStatus = 'dibayar';
            patch.status_bayar = 'dibayar';
          }
          return patch;
        }
        return o;
      });
      return updated;
    });

    // 3. Sinkronkan ulang orders (beserta order_status_history terbaru) dari Supabase
    fetchOrders()
      .then((fresh) => {
        if (Array.isArray(fresh)) {
          setOrders(fresh);
          setOrdersError(null);
        }
      })
      .catch((err) => {
        console.error('[App] Gagal sinkron ulang pesanan setelah update status:', err);
      });

    // 4. Jika pesanan menjadi Selesai, segarkan data produk agar angka "terjual" ikut ter-update otomatis
    if (newStatus === 'Selesai') {
      refreshAllProducts().catch((err) => {
        console.error('[App] Gagal menyegarkan katalog produk setelah pesanan selesai:', err);
      });
    }

    showToast(`Status pesanan #${orderId} berhasil diubah ke "${newStatus}"!`);
    return { success: true, order: updatedServerOrder };
  };

  // Handle Order Placed successfully by Customer
  const handleOrderSuccess = (newOrder) => {
    setOrders((prev) => {
      const filtered = prev.filter((o) => o.id !== newOrder.id && o.order_number !== newOrder.id);
      return [newOrder, ...filtered];
    });
    setCartItems([]);
    // Sinkronisasi instan ke database untuk memastikan item dan rincian transaksi lengkap
    fetchOrders()
      .then((fresh) => {
        if (Array.isArray(fresh)) {
          setOrders(fresh);
          setOrdersError(null);
        }
      })
      .catch((err) => {
        console.error('[App] Gagal sinkron ulang pesanan setelah checkout:', err);
      });
  };

  // Refresh Orders (Admin & Customer; mendukung mode silent di latar belakang)
  const handleRefreshOrders = async (options) => {
    const isSilent = options === true || options?.silent === true;
    try {
      const fresh = await fetchOrders();
      if (Array.isArray(fresh)) {
        setOrders(fresh);
        setOrdersError(null);
        if (!isSilent) {
          showToast(`✨ ${fresh.length} pesanan berhasil dimuat dari database.`);
        }
      }
    } catch (e) {
      console.error('[App] Gagal menyegarkan data pesanan:', e);
      setOrdersError(e?.message || 'Gagal menyegarkan data pesanan.');
      if (!isSilent) {
        showToast('Gagal menyegarkan data pesanan.');
      }
    }
  };

  // Add to Cart (wajib login; selalu gunakan harga terbaru dari products.price & validasi produk/varian aktif + stok)
  const handleAddToCart = (product) => {
    if (!currentUser) {
      pendingViewRef.current = currentView === 'login' ? 'shop' : currentView;
      showToast('⚠️ Silakan login terlebih dahulu untuk menambahkan produk ke keranjang.');
      navigateTo('login');
      return;
    }
    if (isRemovedLegacyItem(product)) return;
    const qtyToAdd = Math.max(1, Number(product.quantity) || 1);
    const isCustom = Boolean(product.isCustom);

    let dbProduct = null;
    let chosenVariant = product.selectedColor || null;

    if (!isCustom) {
      dbProduct = products.find((p) => p.id === product.id || (product.slug && p.slug === product.slug));
      if (!dbProduct || dbProduct.is_active === false) {
        showToast('Produk tidak aktif atau tidak tersedia.');
        return;
      }

      const activeVariants = Array.isArray(dbProduct.variants)
        ? dbProduct.variants.filter((v) => v.is_active !== false)
        : [];

      if (activeVariants.length > 0) {
        if (chosenVariant) {
          chosenVariant =
            activeVariants.find(
              (v) =>
                (product.variant_id && v.id === product.variant_id) ||
                (chosenVariant.id && v.id === chosenVariant.id) ||
                v.name === chosenVariant.name
            ) || null;
        } else {
          chosenVariant = activeVariants.find((v) => (Number(v.stock) || 0) > 0) || null;
        }

        if (!chosenVariant || chosenVariant.is_active === false || (Number(chosenVariant.stock) || 0) <= 0) {
          showToast('Stok varian produk sedang habis atau tidak aktif.');
          return;
        }
      } else if ((Number(dbProduct.stock) || 0) <= 0) {
        showToast('Stok produk sedang habis.');
        return;
      }
    }

    const colorName = chosenVariant?.name || 'Default';
    const authoritativePrice = dbProduct ? Number(dbProduct.price) : (Number(product.price) || 0);
    const authoritativeProduct = dbProduct
      ? {
          ...product,
          id: dbProduct.id,
          slug: dbProduct.slug,
          name: dbProduct.name,
          price: authoritativePrice,
          originalPrice: dbProduct.originalPrice,
          image: product.image || dbProduct.image,
          variant_id: chosenVariant?.id || null,
          selectedColor: chosenVariant
        }
      : { ...product, price: authoritativePrice };

    setCartItems((prev) => {
      const existingIdx = prev.findIndex(
        (item) => item.id === authoritativeProduct.id && (item.selectedColor?.name || 'Default') === colorName
      );

      if (existingIdx > -1) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          price: authoritativePrice,
          quantity: updated[existingIdx].quantity + qtyToAdd
        };
        return updated;
      } else {
        return [
          ...prev,
          {
            ...authoritativeProduct,
            quantity: qtyToAdd,
            selectedColor: chosenVariant
          }
        ];
      }
    });

    showToast(`"${authoritativeProduct.name}" berhasil dimasukkan ke keranjang belanja! ♡`);
  };

  // Update Cart Quantity
  const handleUpdateQuantity = (productId, colorName, newQty) => {
    if (newQty <= 0) return;
    setCartItems((prev) =>
      prev.map((item) => {
        if (item.id === productId && (item.selectedColor?.name || 'Default') === (colorName || 'Default')) {
          return { ...item, quantity: newQty };
        }
        return item;
      })
    );
  };

  // Remove Item from Cart
  const handleRemoveFromCart = (productId, colorName) => {
    setCartItems((prev) =>
      prev.filter(
        (item) => !(item.id === productId && (item.selectedColor?.name || 'Default') === (colorName || 'Default'))
      )
    );
    showToast('Produk dihapus dari keranjang.');
  };

  // Toggle Wishlist (Wajib login; guest diarahkan ke Login lalu kembali setelah berhasil)
  const handleToggleWishlist = (product) => {
    if (!currentUser) {
      pendingViewRef.current = currentView === 'login' ? 'account-wishlist' : currentView;
      showToast('⚠️ Silakan login terlebih dahulu untuk menyimpan Wishlist.');
      navigateTo('login');
      return;
    }
    if (wishlist.includes(product.id)) {
      setWishlist((prev) => prev.filter((id) => id !== product.id));
      showToast(`"${product.name}" dihapus dari Wishlist.`);
    } else {
      setWishlist((prev) => [...prev, product.id]);
      showToast(`"${product.name}" ditambahkan ke Wishlist! ♡`);
    }
  };

  // Navigate to Product Detail
  const handleSelectProduct = (product) => {
    navigateTo('product-detail', { product });
  };

  // General Navigation
  const handleNavigate = (viewId, categoryId = 'all') => {
    navigateTo(viewId, { categoryId });
  };

  // Tombol "← Kembali" di HP: tutup modal dulu -> history.back() -> parent logis jika direct link
  const handleMobileBack = () => {
    if (activeModalRef.current) {
      closeModal();
      return;
    }
    if (historyIdxRef.current > 0) {
      window.history.back();
      return;
    }
    const parent = getLogicalParentRoute(currentView, { orderParam: routeOrderParam });
    navigateTo(parent.view, { orderId: parent.orderParam || null, replace: true });
    if (parent.openCart) {
      setTimeout(() => openModal('cart'), 0);
    }
  };

  const totalCartCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);
  const pendingOrdersCount = orders.filter(
    (o) => o.status === 'Dirajut' || o.status === 'Packing' || o.status === 'Diantar'
  ).length;

  // ── LOADING SCREEN saat auth belum selesai dicek ─────────────────────
  if (authLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', flexDirection: 'column', gap: '16px' }}>
        <div style={{ width: '40px', height: '40px', border: '4px solid #FF86C1', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
        <p style={{ color: '#888', fontSize: '14px' }}>Memuat sesi login...</p>
      </div>
    );
  }

  return (
    <div className="app-root">
      {/* 1. Header / Navbar */}
      {isAdminMode ? (
        <AdminNavbar
          onSwitchRole={handleSwitchRole}
          pendingOrdersCount={pendingOrdersCount}
          onNavigate={handleNavigate}
          currentView={currentView}
          currentUser={currentUser}
          onLogout={handleLogout}
        />
      ) : (
        <Navbar
          currentRole={userRole}
          onSwitchRole={handleSwitchRole}
          pendingOrdersCount={currentUser ? pendingOrdersCount : 0}
          currentView={currentView}
          setCurrentView={(viewId) => navigateTo(viewId)}
          cartCount={totalCartCount}
          wishlistCount={currentUser ? wishlist.length : 0}
          onOpenCart={() => openModal('cart')}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onSelectCategory={setSelectedCategory}
          currentUser={currentUser}
          onLogout={handleLogout}
          mobileMenuOpen={isMobileMenuOpen}
          onOpenMobileMenu={() => openModal('menu')}
          onCloseMobileMenu={closeModal}
        />
      )}

      {/* Bar Tombol "← Kembali" khusus Mobile di semua halaman selain Home */}
      {currentView !== 'home' && (
        <div className="mobile-back-bar">
          <div className="container mobile-back-bar-inner">
            <button
              type="button"
              className="mobile-back-btn"
              onClick={handleMobileBack}
              aria-label="Kembali ke halaman sebelumnya"
            >
              <ArrowLeft size={18} />
              <span>Kembali</span>
            </button>
            <span className="mobile-back-page-title">
              {getPageBackBarTitle(currentView, { orderParam: routeOrderParam })}
            </span>
          </div>
        </div>
      )}

      {/* 2. Main View Switcher */}
      <main className="main-content-body">
        {/* Login Page */}
        {currentView === 'login' && (
          <LoginPage
            onLoginSuccess={handleLoginSuccess}
            onNavigate={handleNavigate}
            showToast={showToast}
          />
        )}

        {/* Admin Portal View (hanya untuk role admin yang terverifikasi) */}
        {currentView === 'admin' && userRole === 'admin' && (
          <AdminPortalPage
            products={adminProducts}
            orders={orders}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onNavigate={handleNavigate}
            onSwitchRole={handleSwitchRole}
            onRefreshOrders={handleRefreshOrders}
            showToast={showToast}
            currentUser={currentUser}
          />
        )}

        {currentView === 'home' && (
          <HomePage
            products={products}
            reviews={reviews}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
            wishlist={currentUser ? wishlist : []}
            onToggleWishlist={handleToggleWishlist}
            onNavigate={handleNavigate}
            onOpenCustomOrder={() => openModal('custom-order')}
          />
        )}

        {currentView === 'shop' && (
          <ShopPage
            products={products}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
            wishlist={currentUser ? wishlist : []}
            onToggleWishlist={handleToggleWishlist}
            initialCategory={selectedCategory}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
          />
        )}

        {currentView === 'product-detail' && (
          <ProductDetailPage
            product={selectedProduct}
            allProducts={products}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
            wishlist={currentUser ? wishlist : []}
            onToggleWishlist={handleToggleWishlist}
            onBackToShop={() => navigateTo('shop')}
            showToast={showToast}
          />
        )}

        {currentView === 'checkout' && currentUser && (
          <CheckoutPage
            cartItems={cartItems}
            products={products}
            onBackToCart={(target) => {
              if (target === 'account-replace' || target === 'account') {
                navigateTo('account', { replace: true });
                return;
              }
              navigateTo('shop');
              if (cartItems.length > 0) {
                setTimeout(() => openModal('cart'), 0);
              }
            }}
            onOrderSuccess={handleOrderSuccess}
            onRefreshOrders={handleRefreshOrders}
            showToast={showToast}
            currentUser={currentUser}
          />
        )}

        {currentUser &&
          (currentView === 'account' ||
            currentView === 'account-profile' ||
            currentView === 'account-wishlist' ||
            currentView === 'account-chat') && (
          <MyAccountPage
            userOrders={orders}
            ordersError={ordersError}
            onRetryOrders={handleRefreshOrders}
            wishlist={wishlist}
            allProducts={products}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
            onToggleWishlist={handleToggleWishlist}
            trackingOnly={currentView === 'account'}
            activeTab={
              currentView === 'account-wishlist'
                ? 'wishlist'
                : currentView === 'account-chat'
                ? 'chat'
                : currentView === 'account-profile'
                ? 'dashboard'
                : 'orders'
            }
            showToast={showToast}
            onSwitchRole={handleSwitchRole}
            currentUser={currentUser}
            onLogout={handleLogout}
            onOpenChatWithOrder={(order) => {
              setActiveOrderForChat(order);
              navigateTo('account-chat');
            }}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onNavigate={handleNavigate}
            onReviewSubmitted={refreshProductsAndReviews}
            selectedOrderId={routeOrderParam}
            onOpenOrderDetail={(orderId) => navigateTo('account', { orderId })}
            onCloseOrderDetail={() => {
              if (historyIdxRef.current > 0 && routeOrderParam) {
                window.history.back();
              } else {
                navigateTo('account', { replace: true });
              }
            }}
          />
        )}

        {currentView === 'about' && (
          <AboutPage onNavigate={handleNavigate} />
        )}

        {/* Halaman 404 untuk route tidak dikenal */}
        {currentView === 'not-found' && (
          <section className="not-found-view container fade-in">
            <div className="not-found-card">
              <span className="not-found-code">404</span>
              <h1>Halaman Tidak Ditemukan</h1>
              <p>
                Maaf, halaman yang kamu cari tidak tersedia atau alamat URL sudah berubah.
              </p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigateTo('home', { replace: true })}
              >
                Kembali ke Home
              </button>
            </div>
          </section>
        )}
      </main>

      {/* 3. Footer */}
      {isAdminMode ? (
        <footer className="admin-footer-simple">
          <div className="container admin-footer-container">
            <span>© 2026 Knot & Bloom • <strong>Admin Studio Portal</strong></span>
            <span className="admin-footer-tag">Sistem Manajemen Toko & Pesanan Terintegrasi Supabase</span>
          </div>
        </footer>
      ) : (
        <Footer setCurrentView={(viewId) => navigateTo(viewId)} />
      )}

      {/* 4. Storefront Features & Modals (Tersedia untuk Guest & Pembeli) */}
      {!isAdminMode && (
        <>
          <CartDrawer
            isOpen={isCartOpen}
            onClose={closeModal}
            cartItems={cartItems}
            products={products}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveFromCart}
            onProceedToCheckout={() => {
              if (!currentUser) {
                pendingViewRef.current = 'checkout';
                showToast('⚠️ Silakan login terlebih dahulu untuk melanjutkan ke Checkout.');
                navigateTo('login');
              } else {
                navigateTo('checkout');
              }
            }}
            onSelectProduct={handleSelectProduct}
            onGoToShop={() => navigateTo('shop')}
          />

          <CustomOrderModal
            isOpen={isCustomOrderOpen}
            onClose={closeModal}
            onAddToCart={handleAddToCart}
            showToast={showToast}
          />

          <GiftChatbot
            products={products}
            onSelectProduct={handleSelectProduct}
            onAddToCart={handleAddToCart}
            onNavigate={handleNavigate}
            showToast={showToast}
            isOpenControlled={isChatbotOpen}
            onOpenChange={(nextOpen) => (nextOpen ? openModal('chatbot') : closeModal())}
            hideLauncher={currentView === 'checkout' || Boolean(activeModal)}
          />
        </>
      )}

      {/* 7. Toast Notifications */}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <CheckCircle2 size={20} color="#FF86C1" />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

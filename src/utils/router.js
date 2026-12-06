/**
 * URL Router ringan berbasis HTML5 History API untuk Knot & Bloom.
 * Mendukung URL tersendiri untuk setiap halaman, riwayat browser/HP Back,
 * fallback parent logis saat dibuka langsung lewat link, dan halaman 404.
 */

export const parseRouteFromPath = (rawPathname = '/') => {
  const cleanPath = String(rawPathname || '/')
    .replace(/\/+$/, '') || '/';
  const lower = cleanPath.toLowerCase();

  if (lower === '/' || lower === '/home') {
    return { view: 'home', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/diy-kit' || lower.startsWith('/diy-kit/')) {
    return { view: 'shop', productParam: null, orderParam: null, legacyRedirect: '/shop' };
  }
  if (lower === '/shop' || lower === '/katalog') {
    return { view: 'shop', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower.startsWith('/produk/')) {
    const slugOrId = decodeURIComponent(cleanPath.slice('/produk/'.length)).trim();
    if (slugOrId) {
      return { view: 'product-detail', productParam: slugOrId, orderParam: null, legacyRedirect: null };
    }
    return { view: 'shop', productParam: null, orderParam: null, legacyRedirect: '/shop' };
  }
  if (lower === '/checkout') {
    return { view: 'checkout', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/lacak-pesanan' || lower === '/pesanan') {
    return { view: 'account', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/akun' || lower === '/profil' || lower === '/profile') {
    return { view: 'account-profile', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower.startsWith('/pesanan/')) {
    const orderId = decodeURIComponent(cleanPath.slice('/pesanan/'.length)).trim();
    return { view: 'account', productParam: null, orderParam: orderId || null, legacyRedirect: null };
  }
  if (lower === '/wishlist') {
    return { view: 'account-wishlist', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/chat') {
    return { view: 'account-chat', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/login' || lower === '/daftar') {
    return { view: 'login', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/about' || lower === '/tentang') {
    return { view: 'about', productParam: null, orderParam: null, legacyRedirect: null };
  }
  if (lower === '/admin' || lower.startsWith('/admin/')) {
    return { view: 'admin', productParam: null, orderParam: null, legacyRedirect: null };
  }

  return { view: 'not-found', productParam: null, orderParam: null, legacyRedirect: null };
};

export const viewToPath = (view, { product = null, productParam = null, orderId = null } = {}) => {
  switch (view) {
    case 'home':
      return '/';
    case 'shop':
      return '/shop';
    case 'product-detail': {
      const param = product?.slug || product?.id || productParam;
      return param ? `/produk/${encodeURIComponent(param)}` : '/shop';
    }
    case 'checkout':
      return '/checkout';
    case 'account':
      return orderId ? `/pesanan/${encodeURIComponent(orderId)}` : '/lacak-pesanan';
    case 'account-profile':
      return '/akun';
    case 'account-wishlist':
      return '/wishlist';
    case 'account-chat':
      return '/chat';
    case 'login':
      return '/login';
    case 'about':
      return '/about';
    case 'admin':
      return '/admin';
    default:
      return '/';
  }
};

export const getLogicalParentRoute = (view, { orderParam = null } = {}) => {
  if (view === 'product-detail') return { view: 'shop', openCart: false };
  if (view === 'checkout') return { view: 'shop', openCart: true };
  if (view === 'account' && orderParam) return { view: 'account', orderParam: null, openCart: false };
  return { view: 'home', openCart: false };
};

export const getPageBackBarTitle = (view, { orderParam = null } = {}) => {
  switch (view) {
    case 'shop':
      return 'Katalog Produk';
    case 'product-detail':
      return 'Detail Produk';
    case 'checkout':
      return 'Checkout & Pembayaran';
    case 'account':
      return orderParam ? `Detail Pesanan #${orderParam}` : 'Lacak Pesanan';
    case 'account-profile':
      return 'Profil Akun';
    case 'account-wishlist':
      return 'Wishlist Saya';
    case 'account-chat':
      return 'Chat dengan Admin';
    case 'login':
      return 'Masuk / Daftar';
    case 'about':
      return 'Tentang Kami';
    case 'admin':
      return 'Panel Admin';
    case 'not-found':
      return 'Halaman Tidak Ditemukan';
    default:
      return 'Knot & Bloom';
  }
};

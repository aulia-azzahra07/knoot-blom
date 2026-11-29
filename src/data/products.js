export const CATEGORIES = [
  { id: 'all', name: 'Semua Produk', icon: 'Sparkles', color: '#FF86C1' },
  { id: 'aksesoris', name: 'Aksesoris', icon: 'Heart', color: '#5DE5AB' },
  { id: 'tas-rajut', name: 'Tas Rajut', icon: 'ShoppingBag', color: '#A7D8FF' },
  { id: 'amigurumi', name: 'Amigurumi', icon: 'Smile', color: '#FEDEA4' },
];

// Data produk tidak lagi disimpan lokal agar tidak bentrok dengan database.
// Semua halaman (Home, Shop, Detail Produk, Keranjang, Checkout) mengambil produk dari tabel `products` di Supabase.
export const PRODUCTS = [];

// Ulasan diambil langsung dari tabel `reviews` di Supabase.
export const TESTIMONIALS = [];

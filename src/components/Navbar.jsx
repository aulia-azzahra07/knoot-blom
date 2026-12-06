import React, { useState } from 'react';
import { Search, Heart, ShoppingBag, User, Menu, X, LogIn, LogOut, Shield } from 'lucide-react';

export default function Navbar({
  currentRole = null,
  onSwitchRole,
  pendingOrdersCount = 0,
  currentView,
  setCurrentView,
  cartCount,
  wishlistCount,
  onOpenCart,
  searchQuery,
  setSearchQuery,
  onSelectCategory,
  currentUser = null,
  onLogout = null,
  mobileMenuOpen = false,
  onOpenMobileMenu = null,
  onCloseMobileMenu = null
}) {
  const [localMenuOpen, setLocalMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const isDrawerOpen = onOpenMobileMenu ? mobileMenuOpen : localMenuOpen;

  const openDrawer = () => {
    setSearchOpen(false);
    if (onOpenMobileMenu) {
      onOpenMobileMenu();
    } else {
      setLocalMenuOpen(true);
    }
  };

  const closeDrawer = () => {
    if (onCloseMobileMenu) {
      onCloseMobileMenu();
    } else {
      setLocalMenuOpen(false);
    }
  };

  const isAdminUser = currentUser?.role === 'admin';

  const navLinks = [
    { id: 'home', label: 'Beranda' },
    { id: 'shop', label: 'Belanja' },
    ...(!isAdminUser
      ? [{ id: 'account', label: 'Lacak Pesanan', badge: currentUser ? pendingOrdersCount : 0 }]
      : []),
    { id: 'about', label: 'Tentang Kami' }
  ];

  const handleNavClick = (viewId) => {
    if (isDrawerOpen) closeDrawer();
    setSearchOpen(false);
    setCurrentView(viewId);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setCurrentView('shop');
      setSearchOpen(false);
    }
  };

  return (
    <>
      <header className="navbar-header">
        <nav className="navbar-container container">
          {/* Brand Logo */}
          <div
            className="navbar-brand"
            role="button"
            tabIndex={0}
            onClick={() => handleNavClick('home')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') handleNavClick('home');
            }}
          >
            <div className="logo-icon-wrap">
              <svg width="34" height="34" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="50" cy="50" r="44" fill="#FF86C1" />
                <path d="M26 48 C26 26 74 26 74 48 C74 70 26 70 26 48 Z" stroke="#FFF" strokeWidth="5" strokeLinecap="round" />
                <path d="M30 32 C42 68 58 68 70 32" stroke="#FFF" strokeWidth="5" strokeLinecap="round" />
                <circle cx="72" cy="28" r="12" fill="#FEDEA4" />
                <circle cx="32" cy="72" r="9" fill="#5DE5AB" />
              </svg>
            </div>
            <div className="brand-text">
              <div className="brand-title">
                <span>Knot</span>
                <span className="brand-amp">&</span>
                <span>Bloom</span>
              </div>
              <span className="brand-tagline">Crafting Happiness One Stitch at a Time ♡</span>
            </div>
          </div>

          {/* Desktop Nav Links */}
          <ul className="navbar-menu">
            {navLinks.map((link) => (
              <li key={link.id}>
                <button
                  type="button"
                  className={`nav-link-btn ${currentView === link.id ? 'active' : ''}`}
                  onClick={() => handleNavClick(link.id)}
                >
                  {link.label}
                  {link.badge > 0 && <span className="nav-badge-alert">{link.badge}</span>}
                  {currentView === link.id && <span className="active-dot" />}
                </button>
              </li>
            ))}
          </ul>

          {/* Action Icons */}
          <div className="navbar-actions">
            {/* Cari */}
            <button
              type="button"
              className={`action-icon-btn ${searchOpen ? 'active' : ''}`}
              onClick={() => setSearchOpen(!searchOpen)}
              title="Cari Produk"
              aria-label="Cari Produk"
            >
              <Search size={20} />
            </button>

            {/* Wishlist (Desktop) */}
            <button
              type="button"
              className="action-icon-btn wishlist-btn desktop-only-action"
              onClick={() => handleNavClick('account-wishlist')}
              title="Wishlist Favorit"
              aria-label="Wishlist Favorit"
            >
              <Heart size={20} />
              {wishlistCount > 0 && <span className="action-badge wishlist-badge">{wishlistCount}</span>}
            </button>

            {/* Keranjang */}
            <button
              type="button"
              className="action-icon-btn cart-btn"
              onClick={onOpenCart}
              title="Keranjang Belanja"
              aria-label="Keranjang Belanja"
            >
              <ShoppingBag size={20} />
              {cartCount > 0 && <span className="action-badge cart-badge">{cartCount}</span>}
            </button>

            {/* Ikon Akun khusus Mobile (sticky top bar: cari, keranjang, akun, hamburger) */}
            <button
              type="button"
              className={`action-icon-btn mobile-account-btn ${
                currentView === 'account-profile' || currentView === 'login' || currentView === 'admin' ? 'active' : ''
              }`}
              onClick={() =>
                handleNavClick(
                  currentUser ? (currentUser.role === 'admin' ? 'admin' : 'account-profile') : 'login'
                )
              }
              title={currentUser ? `Profil: ${currentUser.name}` : 'Masuk / Daftar'}
              aria-label={currentUser ? 'Profil Saya' : 'Masuk atau Daftar'}
            >
              <User size={20} />
              {currentUser && <span className="mobile-account-online-dot" />}
            </button>

            {/* Admin Direct Button (Desktop only — di HP tersedia dalam drawer) */}
            {currentUser && currentUser.role === 'admin' && (
              <button
                type="button"
                className={`admin-panel-shortcut-btn desktop-only-action ${currentView === 'admin' ? 'active' : ''}`}
                onClick={() => {
                  if (onSwitchRole) onSwitchRole('admin');
                  handleNavClick('admin');
                }}
                title="Panel Admin Toko"
              >
                <Shield size={16} />
                <span>Admin Panel</span>
                {pendingOrdersCount > 0 && (
                  <span className="admin-shortcut-badge">{pendingOrdersCount}</span>
                )}
              </button>
            )}

            {/* User pill atau tombol Login (Desktop only — di HP tersedia ikon Akun & drawer) */}
            <div className="user-profile-relative-wrap desktop-only-action">
              {currentUser ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    className={`user-pill-btn ${currentView === 'account-profile' ? 'active' : ''}`}
                    onClick={() => handleNavClick(currentUser.role === 'admin' ? 'admin' : 'account-profile')}
                    title={`Profil: ${currentUser.name}`}
                  >
                    <div className="user-avatar-mini icon-avatar-circle">
                      <User size={15} color="#E63985" />
                    </div>
                    <div className="user-pill-text-col">
                      <span className="user-name-text">{currentUser.name?.split(' ')[0]}</span>
                      <span className="user-role-subtext">
                        {currentUser.role === 'admin' ? '👑 Admin' : '🌸 Pembeli'}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="action-icon-btn"
                    onClick={onLogout}
                    title="Keluar"
                    aria-label="Keluar"
                    style={{ color: '#888' }}
                  >
                    <LogOut size={18} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`action-icon-btn ${currentView === 'login' ? 'active' : ''}`}
                  onClick={() => handleNavClick('login')}
                  title="Masuk / Daftar"
                  aria-label="Masuk atau Daftar"
                >
                  <LogIn size={20} />
                </button>
              )}
            </div>

            {/* Hamburger Button (Mobile) */}
            <button
              type="button"
              className="mobile-toggle-btn"
              onClick={() => (isDrawerOpen ? closeDrawer() : openDrawer())}
              aria-label={isDrawerOpen ? 'Tutup Menu' : 'Buka Menu'}
              aria-expanded={isDrawerOpen}
            >
              {isDrawerOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </nav>

        {/* Floating Search Bar */}
        {searchOpen && (
          <div className="search-overlay-bar">
            <div className="container search-bar-inner">
              <form onSubmit={handleSearchSubmit} className="search-form">
                <Search size={18} className="search-input-icon" />
                <input
                  type="text"
                  placeholder="Cari produk rajutan, tulip keychain, pouch, bando..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn-primary btn-search-submit">Cari</button>
                <button
                  type="button"
                  className="btn-search-close"
                  onClick={() => setSearchOpen(false)}
                  aria-label="Tutup pencarian"
                >
                  <X size={18} />
                </button>
              </form>
            </div>
          </div>
        )}
      </header>

      {/* Mobile Slide-Over Drawer + Dark Backdrop */}
      {isDrawerOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={closeDrawer}
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <aside className="mobile-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-drawer-header">
              <div className="mobile-drawer-brand" onClick={() => handleNavClick('home')}>
                <svg width="28" height="28" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="50" cy="50" r="44" fill="#FF86C1" />
                  <path d="M26 48 C26 26 74 26 74 48 C74 70 26 70 26 48 Z" stroke="#FFF" strokeWidth="5" strokeLinecap="round" />
                  <path d="M30 32 C42 68 58 68 70 32" stroke="#FFF" strokeWidth="5" strokeLinecap="round" />
                  <circle cx="72" cy="28" r="12" fill="#FEDEA4" />
                  <circle cx="32" cy="72" r="9" fill="#5DE5AB" />
                </svg>
                <span className="brand-title" style={{ fontSize: '1.15rem' }}>
                  <span>Knot</span>
                  <span className="brand-amp">&</span>
                  <span>Bloom</span>
                </span>
              </div>
              <button
                type="button"
                className="mobile-drawer-close-btn"
                onClick={closeDrawer}
                aria-label="Tutup Menu"
              >
                <X size={22} />
              </button>
            </div>

            {currentUser && (
              <div className="mobile-drawer-user-card">
                <div className="user-avatar-mini icon-avatar-circle">
                  <User size={18} color="#E63985" />
                </div>
                <div className="mobile-drawer-user-info">
                  <strong>{currentUser.name || currentUser.email}</strong>
                  <span>{isAdminUser ? '👑 Admin Toko' : '🌸 Pembeli'}</span>
                </div>
              </div>
            )}

            <ul className="mobile-menu-list">
              {navLinks.map((link) => (
                <li key={link.id}>
                  <button
                    type="button"
                    className={`mobile-nav-link ${currentView === link.id ? 'active' : ''}`}
                    onClick={() => handleNavClick(link.id)}
                  >
                    <span>{link.label}</span>
                    {link.badge > 0 && <span className="mobile-nav-badge">{link.badge}</span>}
                  </button>
                </li>
              ))}

              {!isAdminUser && (
                <>
                  {currentUser && (
                    <li key="drawer-profile">
                      <button
                        type="button"
                        className={`mobile-nav-link ${currentView === 'account-profile' ? 'active' : ''}`}
                        onClick={() => handleNavClick('account-profile')}
                      >
                        <span>Profil Saya</span>
                      </button>
                    </li>
                  )}
                  <li key="drawer-wishlist">
                    <button
                      type="button"
                      className={`mobile-nav-link ${currentView === 'account-wishlist' ? 'active' : ''}`}
                      onClick={() => handleNavClick('account-wishlist')}
                    >
                      <span>Wishlist</span>
                      {wishlistCount > 0 && <span className="mobile-nav-badge">{wishlistCount}</span>}
                    </button>
                  </li>
                </>
              )}

              {isAdminUser && (
                <li key="drawer-admin-panel">
                  <button
                    type="button"
                    className={`mobile-nav-link mobile-nav-admin-link ${currentView === 'admin' ? 'active' : ''}`}
                    onClick={() => {
                      if (onSwitchRole) onSwitchRole('admin');
                      handleNavClick('admin');
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <Shield size={17} color="#E63985" />
                      Panel Admin
                    </span>
                    {pendingOrdersCount > 0 && <span className="mobile-nav-badge">{pendingOrdersCount}</span>}
                  </button>
                </li>
              )}
            </ul>

            <div className="mobile-drawer-footer">
              {currentUser ? (
                <button
                  type="button"
                  className="mobile-drawer-logout-btn"
                  onClick={() => {
                    closeDrawer();
                    if (onLogout) onLogout();
                  }}
                >
                  <LogOut size={18} />
                  <span>Keluar</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary mobile-drawer-login-btn"
                  onClick={() => handleNavClick('login')}
                >
                  <LogIn size={18} />
                  <span>Masuk / Daftar</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import confetti from 'canvas-confetti';
import {
  QrCode,
  Building2,
  Wallet,
  Store,
  RefreshCw,
  Download,
  CheckCircle2,
  Clock,
  AlertCircle,
  Sparkles,
  ExternalLink,
  Copy
} from 'lucide-react';
import { checkQrisPaymentStatus } from '../services/paymentService';

function getChannelBadgeIcon(category) {
  if (category === 'bank_transfer') return <Building2 size={15} />;
  if (category === 'ewallet') return <Wallet size={15} />;
  if (category === 'cstore') return <Store size={15} />;
  return <QrCode size={15} />;
}

export default function QrisPaymentModal({
  isOpen,
  qrisData,
  onClose,
  onPaymentPaid,
  onDoneNavigate,
  showToast
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrUrlFailed, setQrUrlFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [paymentState, setPaymentState] = useState('pending'); // 'pending' | 'paid' | 'expired' | 'failed'
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const hasNotifiedPaidRef = useRef(false);

  const formatRupiah = (val) => 'Rp ' + Number(val || 0).toLocaleString('id-ID');

  const channelLabel = qrisData?.channelLabel || (qrisData?.vaNumber ? `${qrisData?.bank || 'Bank'} Virtual Account` : 'QRIS Instan (Midtrans)');
  const isVirtualAccount = Boolean(qrisData?.vaNumber);
  const isMandiriBill = Boolean(qrisData?.billerCode && qrisData?.billKey);
  const isRetailStore = Boolean(qrisData?.paymentCode);
  const hasQrCode = Boolean(qrisData?.qrString || qrisData?.qrUrl);

  // Prioritaskan URL gambar QR resmi langsung dari Midtrans; generate fallback lokal hanya jika URL belum tersedia/gagal
  useEffect(() => {
    let active = true;
    hasNotifiedPaidRef.current = false;
    setPaymentState('pending');
    setQrDataUrl('');
    setQrUrlFailed(false);

    if (!isOpen || !qrisData) return;

    if (qrisData.qrString) {
      QRCode.toDataURL(qrisData.qrString, {
        width: 280,
        margin: 2,
        color: {
          dark: '#1F2937',
          light: '#FFFFFF'
        }
      })
        .then((url) => {
          if (active) setQrDataUrl(url);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [isOpen, qrisData?.orderNumber, qrisData?.qrString, qrisData?.qrUrl]);

  // Hitung mundur batas waktu pembayaran Midtrans
  useEffect(() => {
    if (!isOpen || !qrisData?.expiryTime || paymentState === 'paid') {
      setRemainingSeconds(null);
      return;
    }

    const updateTimer = () => {
      const targetMs = new Date(qrisData.expiryTime).getTime();
      if (!Number.isFinite(targetMs)) {
        setRemainingSeconds(null);
        return;
      }
      const diffSec = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
      setRemainingSeconds(diffSec);
      if (diffSec === 0 && paymentState === 'pending') {
        setPaymentState('expired');
      }
    };

    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [isOpen, qrisData?.expiryTime, paymentState]);

  const handleCheckStatus = useCallback(
    async ({ silent = false } = {}) => {
      if (!qrisData?.orderNumber || checking) return;
      if (!silent) setChecking(true);

      try {
        const res = await checkQrisPaymentStatus(qrisData.orderNumber);
        if (res.paid || res.paymentStatus === 'dibayar') {
          setPaymentState('paid');
          if (!hasNotifiedPaidRef.current) {
            hasNotifiedPaidRef.current = true;
            try { confetti({ particleCount: 85, spread: 70, origin: { y: 0.6 } }); } catch (_) {}
            if (showToast) showToast(`🎉 Pembayaran ${channelLabel} berhasil dikonfirmasi!`);
            if (onPaymentPaid) onPaymentPaid(qrisData.orderNumber);
          }
        } else if (res.paymentStatus === 'kadaluarsa') {
          setPaymentState('expired');
          if (!silent && showToast) showToast('Waktu pembayaran Midtrans telah kedaluwarsa.');
        } else if (res.paymentStatus === 'gagal') {
          setPaymentState('failed');
          if (!silent && showToast) showToast('Pembayaran Midtrans dibatalkan / gagal.');
        } else if (!silent && showToast) {
          showToast('Pembayaran belum masuk. Jika baru saja membayar, tunggu beberapa detik lalu cek lagi ya.');
        }
      } catch (err) {
        if (!silent && showToast) {
          showToast(`❌ ${err.message || 'Gagal mengecek status pembayaran.'}`);
        }
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [qrisData?.orderNumber, channelLabel, checking, onPaymentPaid, showToast]
  );

  // Auto-polling status pembayaran setiap 3.5 detik selama masih menunggu
  useEffect(() => {
    if (!isOpen || !qrisData?.orderNumber || paymentState !== 'pending') return;
    const poll = setInterval(() => {
      handleCheckStatus({ silent: true });
    }, 3500);
    return () => clearInterval(poll);
  }, [isOpen, qrisData?.orderNumber, paymentState, handleCheckStatus]);

  if (!isOpen || !qrisData) return null;

  const copyField = (value, label) => {
    if (!value) return;
    navigator.clipboard.writeText(String(value));
    if (showToast) showToast(`${label} berhasil disalin!`);
  };

  const formatCountdown = (secs) => {
    if (secs === null || secs === undefined) return '';
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const rem = secs % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const displayQrSrc = !qrUrlFailed && qrisData.qrUrl
    ? qrisData.qrUrl
    : (qrisData.qrDirectUrl || qrDataUrl || qrisData.qrUrl || '');

  const headlineTitle = isVirtualAccount
    ? `Transfer ke ${channelLabel}`
    : isMandiriBill
    ? 'Bayar via Mandiri Bill Payment'
    : isRetailStore
    ? `Bayar di Kasir ${channelLabel}`
    : hasQrCode
    ? 'Scan QR Code untuk Membayar'
    : `Lanjutkan Pembayaran ${channelLabel}`;

  const simulatorCopyValue =
    qrisData.vaNumber ||
    qrisData.billKey ||
    qrisData.paymentCode ||
    qrisData.qrDirectUrl ||
    qrisData.qrUrl ||
    qrisData.qrString ||
    '';

  const simulatorCopyLabel = qrisData.vaNumber
    ? 'Salin Nomor VA'
    : qrisData.billKey
    ? 'Salin Bill Key'
    : qrisData.paymentCode
    ? 'Salin Kode Bayar'
    : qrisData.qrUrl
    ? 'Salin URL QR Simulator'
    : 'Salin QR String';

  return createPortal(
    <div
      className="modal-backdrop"
      onClick={() => {
        if (paymentState === 'paid' && onDoneNavigate) {
          onDoneNavigate();
        } else if (onClose) {
          onClose();
        }
      }}
    >
      <div
        className="order-success-modal qris-modal-card fade-in"
        style={{ position: 'relative' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="qris-modal-close-btn"
          aria-label="Tutup popup pembayaran"
          onClick={() => {
            if (paymentState === 'paid' && onDoneNavigate) {
              onDoneNavigate();
            } else if (onClose) {
              onClose();
            }
          }}
        >
          ✕
        </button>

        {paymentState === 'paid' ? (
          <>
            <div className="success-badge-top">
              <CheckCircle2 size={44} color="#059669" />
            </div>
            <h2>Pembayaran Berhasil! ♡</h2>
            <p className="order-num-text">
              Nomor Pesanan: <strong>#{qrisData.orderNumber}</strong>
            </p>
            <p className="order-submsg">
              Pembayaran sebesar <strong>{formatRupiah(qrisData.total)}</strong> sudah terverifikasi lunas oleh Midtrans. Tim Knot &amp; Bloom langsung menyiapkan rajutanmu!
            </p>
            <div className="qris-paid-summary-box">
              <div>
                <span>Metode Pembayaran</span>
                <strong>{channelLabel}</strong>
              </div>
              <div>
                <span>Status Pembayaran</span>
                <strong style={{ color: '#059669' }}>✓ Lunas</strong>
              </div>
              <div>
                <span>Status Pesanan</span>
                <strong>Dirajut</strong>
              </div>
            </div>
            <div className="modal-actions-success" style={{ marginTop: '18px' }}>
              <button
                type="button"
                className="btn-primary"
                onClick={onDoneNavigate || onClose}
              >
                <span>Lihat Pesanan di Akun Saya</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="qris-modal-top-badges">
              <span className="qris-brand-pill">
                {getChannelBadgeIcon(qrisData.category)}
                <span>{channelLabel} • Midtrans</span>
              </span>
              {qrisData.isSandbox && (
                <span className="qris-sandbox-pill">Sandbox Test</span>
              )}
            </div>

            <h2 style={{ marginTop: '10px', marginBottom: '4px' }}>
              {headlineTitle}
            </h2>
            <p className="order-num-text" style={{ marginBottom: '10px' }}>
              Pesanan <strong>#{qrisData.orderNumber}</strong> • Total{' '}
              <strong style={{ color: '#E63985' }}>{formatRupiah(qrisData.total)}</strong>
            </p>

            {remainingSeconds !== null && (
              <div className={`qris-countdown-bar ${paymentState !== 'pending' ? 'expired' : ''}`}>
                <Clock size={15} />
                <span>
                  {paymentState === 'pending'
                    ? `Selesaikan pembayaran dalam ${formatCountdown(remainingSeconds)}`
                    : paymentState === 'expired'
                    ? 'Waktu pembayaran Midtrans sudah kedaluwarsa'
                    : 'Transaksi Midtrans dibatalkan / gagal'}
                </span>
              </div>
            )}

            {/* 1. VIRTUAL ACCOUNT VIEW */}
            {isVirtualAccount && (
              <div className="midtrans-instruction-box">
                <div className="midtrans-code-field">
                  <div className="midtrans-code-meta">
                    <span className="midtrans-code-label">
                      Nomor Virtual Account ({qrisData.bank || channelLabel})
                    </span>
                    <span className="midtrans-code-value">{qrisData.vaNumber}</span>
                  </div>
                  <button
                    type="button"
                    className="midtrans-copy-pill"
                    onClick={() => copyField(qrisData.vaNumber, 'Nomor Virtual Account')}
                  >
                    <Copy size={13} />
                    <span>Salin</span>
                  </button>
                </div>

                <div className="midtrans-code-field">
                  <div className="midtrans-code-meta">
                    <span className="midtrans-code-label">Nominal Transfer Tepat</span>
                    <span className="midtrans-code-value">{formatRupiah(qrisData.total)}</span>
                  </div>
                  <button
                    type="button"
                    className="midtrans-copy-pill"
                    onClick={() => copyField(qrisData.total, 'Nominal pembayaran')}
                  >
                    <Copy size={13} />
                    <span>Salin</span>
                  </button>
                </div>

                <ol className="midtrans-steps-list">
                  <li>Buka aplikasi m-Banking / Internet Banking / ATM {qrisData.bank || ''}.</li>
                  <li>Pilih menu <strong>Transfer Virtual Account</strong> lalu masukkan nomor VA di atas.</li>
                  <li>Status pesanan otomatis menjadi <strong>Lunas</strong> setelah transfer berhasil.</li>
                </ol>
              </div>
            )}

            {/* 2. MANDIRI BILL PAYMENT VIEW */}
            {!isVirtualAccount && isMandiriBill && (
              <div className="midtrans-instruction-box">
                <div className="midtrans-code-field">
                  <div className="midtrans-code-meta">
                    <span className="midtrans-code-label">Kode Perusahaan (Biller Code)</span>
                    <span className="midtrans-code-value">{qrisData.billerCode}</span>
                  </div>
                  <button
                    type="button"
                    className="midtrans-copy-pill"
                    onClick={() => copyField(qrisData.billerCode, 'Kode Perusahaan')}
                  >
                    <Copy size={13} />
                    <span>Salin</span>
                  </button>
                </div>

                <div className="midtrans-code-field">
                  <div className="midtrans-code-meta">
                    <span className="midtrans-code-label">Kode Pembayaran (Bill Key)</span>
                    <span className="midtrans-code-value">{qrisData.billKey}</span>
                  </div>
                  <button
                    type="button"
                    className="midtrans-copy-pill"
                    onClick={() => copyField(qrisData.billKey, 'Bill Key')}
                  >
                    <Copy size={13} />
                    <span>Salin</span>
                  </button>
                </div>

                <ol className="midtrans-steps-list">
                  <li>Buka <strong>Livin’ by Mandiri</strong>, pilih menu <strong>Bayar</strong> &rarr; <strong>Multipayment</strong>.</li>
                  <li>Masukkan <strong>Biller Code</strong> dan <strong>Bill Key</strong> di atas lalu konfirmasi nominal.</li>
                </ol>
              </div>
            )}

            {/* 3. INDOMARET / ALFAMART PAYMENT CODE VIEW */}
            {!isVirtualAccount && !isMandiriBill && isRetailStore && (
              <div className="midtrans-instruction-box">
                <div className="midtrans-code-field">
                  <div className="midtrans-code-meta">
                    <span className="midtrans-code-label">Kode Pembayaran {channelLabel}</span>
                    <span className="midtrans-code-value">{qrisData.paymentCode}</span>
                  </div>
                  <button
                    type="button"
                    className="midtrans-copy-pill"
                    onClick={() => copyField(qrisData.paymentCode, 'Kode Pembayaran')}
                  >
                    <Copy size={13} />
                    <span>Salin</span>
                  </button>
                </div>

                <ol className="midtrans-steps-list">
                  <li>Kunjungi gerai <strong>{channelLabel}</strong> terdekat.</li>
                  <li>Sampaikan ke kasir ingin membayar transaksi <strong>Midtrans / Merchant Online</strong> dengan kode di atas.</li>
                </ol>
              </div>
            )}

            {/* 4. QRIS / GOPAY QR CODE VIEW */}
            {!isVirtualAccount && !isMandiriBill && !isRetailStore && hasQrCode && (
              <div className="qris-code-frame">
                {displayQrSrc ? (
                  <img
                    src={displayQrSrc}
                    alt={`QR Code ${channelLabel} ${qrisData.orderNumber}`}
                    className="qris-code-img"
                    onError={() => {
                      if (!qrUrlFailed && qrisData.qrUrl) {
                        setQrUrlFailed(true);
                      }
                    }}
                  />
                ) : (
                  <div className="qris-code-fallback">
                    <AlertCircle size={28} color="#E63985" />
                    <span>QR Code tidak tersedia.</span>
                  </div>
                )}
                <span className="qris-supported-wallets">
                  {qrisData.channelId === 'gopay'
                    ? 'Scan QR menggunakan aplikasi Gojek / GoPay atau klik tombol buka aplikasi di bawah.'
                    : 'Mendukung GoPay • OVO • DANA • ShopeePay • LinkAja • BCA/BRI/Mandiri/BNI QRIS'}
                </span>
                {qrisData.deeplinkUrl && (
                  <a
                    href={qrisData.deeplinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="midtrans-deeplink-btn"
                  >
                    <span>Buka Aplikasi {channelLabel}</span>
                    <ExternalLink size={16} />
                  </a>
                )}
              </div>
            )}

            {/* 5. E-WALLET DEEPLINK ONLY (SHOPEEPAY) */}
            {!isVirtualAccount && !isMandiriBill && !isRetailStore && !hasQrCode && qrisData.deeplinkUrl && (
              <div className="midtrans-instruction-box">
                <a
                  href={qrisData.deeplinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="midtrans-deeplink-btn"
                >
                  <span>Lanjutkan ke {channelLabel}</span>
                  <ExternalLink size={16} />
                </a>
                <ol className="midtrans-steps-list">
                  <li>Klik tombol di atas untuk membuka halaman konfirmasi PIN {channelLabel}.</li>
                  <li>Setelah selesai konfirmasi, kembali ke sini lalu klik <strong>Cek Status Pembayaran</strong>.</li>
                </ol>
              </div>
            )}

            <div className="qris-action-buttons-row">
              <button
                type="button"
                className="btn-primary qris-check-btn"
                onClick={() => handleCheckStatus({ silent: false })}
                disabled={checking}
              >
                <RefreshCw size={16} className={checking ? 'spin-icon' : ''} />
                <span>{checking ? 'Memeriksa...' : 'Cek Status Pembayaran'}</span>
              </button>

              {displayQrSrc && !isVirtualAccount && !isMandiriBill && !isRetailStore && (
                <a
                  href={displayQrSrc}
                  download={`QR-${qrisData.orderNumber}.png`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-outline-pink qris-download-btn"
                >
                  <Download size={16} />
                  <span>Simpan QR</span>
                </a>
              )}
            </div>

            {qrisData.isSandbox && (
              <div className="qris-sandbox-guide">
                <Sparkles size={15} color="#B45309" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Mode Uji Coba (Sandbox):</strong> Untuk simulasi bayar sukses tanpa uang asli, buka{' '}
                  <a
                    href={qrisData.simulatorUrl || 'https://simulator.sandbox.midtrans.com/'}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#B45309', textDecoration: 'underline', fontWeight: 700 }}
                  >
                    {qrisData.simulatorLabel || 'Midtrans Payment Simulator'} <ExternalLink size={12} style={{ display: 'inline' }} />
                  </a>
                  {qrisData.billerCode ? ` (Biller Code: ${qrisData.billerCode})` : ''}.
                  {simulatorCopyValue && (
                    <div style={{ marginTop: '6px' }}>
                      <button
                        type="button"
                        className="qris-copy-sim-btn"
                        onClick={() => copyField(simulatorCopyValue, simulatorCopyLabel)}
                      >
                        <Copy size={12} />
                        <span>{simulatorCopyLabel}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              className="qris-later-link"
              onClick={onClose}
            >
              Tutup &amp; Lihat di Pesanan Saya
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}

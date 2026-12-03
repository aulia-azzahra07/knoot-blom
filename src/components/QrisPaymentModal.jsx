import React, { useEffect, useState, useCallback, useRef } from 'react';
import QRCode from 'qrcode';
import confetti from 'canvas-confetti';
import {
  QrCode,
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

export default function QrisPaymentModal({
  isOpen,
  qrisData,
  onClose,
  onPaymentPaid,
  onDoneNavigate,
  showToast
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [checking, setChecking] = useState(false);
  const [paymentState, setPaymentState] = useState('pending'); // 'pending' | 'paid' | 'expired' | 'failed'
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const hasNotifiedPaidRef = useRef(false);

  const formatRupiah = (val) => 'Rp ' + Number(val || 0).toLocaleString('id-ID');

  // Generate PNG QR Code dari qr_string Midtrans
  useEffect(() => {
    let active = true;
    hasNotifiedPaidRef.current = false;
    setPaymentState('pending');
    setQrDataUrl('');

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
        .catch(() => {
          if (active && qrisData.qrUrl) setQrDataUrl(qrisData.qrUrl);
        });
    } else if (qrisData.qrUrl) {
      setQrDataUrl(qrisData.qrUrl);
    }

    return () => {
      active = false;
    };
  }, [isOpen, qrisData?.orderNumber, qrisData?.qrString, qrisData?.qrUrl]);

  // Hitung mundur batas waktu pembayaran QRIS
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
            if (showToast) showToast('🎉 Pembayaran QRIS berhasil dikonfirmasi!');
            if (onPaymentPaid) onPaymentPaid(qrisData.orderNumber);
          }
        } else if (res.paymentStatus === 'kadaluarsa') {
          setPaymentState('expired');
          if (!silent && showToast) showToast('Waktu pembayaran QRIS telah kedaluwarsa.');
        } else if (res.paymentStatus === 'gagal') {
          setPaymentState('failed');
          if (!silent && showToast) showToast('Pembayaran QRIS dibatalkan / gagal.');
        } else if (!silent && showToast) {
          showToast('Pembayaran belum masuk. Jika sudah scan, tunggu beberapa detik lalu cek lagi ya.');
        }
      } catch (err) {
        if (!silent && showToast) {
          showToast(`❌ ${err.message || 'Gagal mengecek status QRIS.'}`);
        }
      } finally {
        if (!silent) setChecking(false);
      }
    },
    [qrisData?.orderNumber, checking, onPaymentPaid, showToast]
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

  const formatCountdown = (secs) => {
    if (secs === null || secs === undefined) return '';
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const displayQrSrc = qrDataUrl || qrisData.qrUrl || '';

  return (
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
          aria-label="Tutup popup QRIS"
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
            <h2>Pembayaran QRIS Berhasil! ♡</h2>
            <p className="order-num-text">
              Nomor Pesanan: <strong>#{qrisData.orderNumber}</strong>
            </p>
            <p className="order-submsg">
              Pembayaran sebesar <strong>{formatRupiah(qrisData.total)}</strong> sudah terverifikasi lunas oleh Midtrans GoTo. Tim Knot &amp; Bloom langsung menyiapkan rajutanmu!
            </p>
            <div className="qris-paid-summary-box">
              <div>
                <span>Metode Pembayaran</span>
                <strong>QRIS Instan (Midtrans)</strong>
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
                <QrCode size={15} />
                <span>QRIS Midtrans (GoTo)</span>
              </span>
              {qrisData.isSandbox && (
                <span className="qris-sandbox-pill">Sandbox Test</span>
              )}
            </div>

            <h2 style={{ marginTop: '10px', marginBottom: '4px' }}>
              Scan QR Code untuk Membayar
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
                    ? 'Waktu pembayaran QRIS sudah kedaluwarsa'
                    : 'Transaksi QRIS dibatalkan / gagal'}
                </span>
              </div>
            )}

            <div className="qris-code-frame">
              {displayQrSrc ? (
                <img
                  src={displayQrSrc}
                  alt={`QR Code QRIS ${qrisData.orderNumber}`}
                  className="qris-code-img"
                />
              ) : (
                <div className="qris-code-fallback">
                  <AlertCircle size={28} color="#E63985" />
                  <span>QR Code tidak tersedia.</span>
                </div>
              )}
              <span className="qris-supported-wallets">
                Mendukung GoPay • OVO • DANA • ShopeePay • LinkAja • BCA/BRI/Mandiri/BNI QRIS
              </span>
            </div>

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

              {displayQrSrc && (
                <a
                  href={displayQrSrc}
                  download={`QRIS-${qrisData.orderNumber}.png`}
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
                  <strong>Mode Uji Coba (Sandbox):</strong> Untuk simulasi bayar sukses tanpa uang asli, salin{' '}
                  {qrisData.qrUrl ? 'URL QR Code' : 'QR String'} lalu buka{' '}
                  <a
                    href="https://simulator.sandbox.midtrans.com/qris/index"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#B45309', textDecoration: 'underline', fontWeight: 700 }}
                  >
                    Midtrans QRIS Simulator <ExternalLink size={12} style={{ display: 'inline' }} />
                  </a>
                  .
                  {(qrisData.qrUrl || qrisData.qrString) && (
                    <div style={{ marginTop: '6px' }}>
                      <button
                        type="button"
                        className="qris-copy-sim-btn"
                        onClick={() => {
                          navigator.clipboard.writeText(qrisData.qrUrl || qrisData.qrString);
                          if (showToast) {
                            showToast(
                              qrisData.qrUrl
                                ? 'URL QR Code disalin! Paste ke Midtrans QRIS Simulator.'
                                : 'String QRIS disalin!'
                            );
                          }
                        }}
                      >
                        <Copy size={12} />
                        <span>{qrisData.qrUrl ? 'Salin URL QR Simulator' : 'Salin QR String'}</span>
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
    </div>
  );
}

const SIMULATOR_ORIGIN = 'https://simulator.sandbox.midtrans.com';

export const MIDTRANS_CATEGORY_META = [
  {
    id: 'qris',
    title: 'QRIS Instan',
    subtitle: '1 kode QR untuk semua e-wallet & m-banking'
  },
  {
    id: 'ewallet',
    title: 'E-Wallet Langsung',
    subtitle: 'Hubungkan langsung ke aplikasi GoPay atau ShopeePay'
  }
];

export const MIDTRANS_CHANNELS = [
  {
    id: 'qris',
    label: 'QRIS Instan',
    shortLabel: 'QRIS',
    orderMethodLabel: 'QRIS',
    category: 'qris',
    badge: 'Instan & Otomatis',
    description: 'Scan kode QR via GoPay, OVO, DANA, ShopeePay, LinkAja, atau Mobile Banking (BCA, BRI, Mandiri, BNI).',
    paymentType: 'qris',
    expiryMinutes: 15,
    simulatorPath: '/qris/index',
    simulatorLabel: 'Midtrans QRIS Simulator',
    accentColor: '#E63985'
  },
  {
    id: 'gopay',
    label: 'GoPay',
    shortLabel: 'GoPay',
    orderMethodLabel: 'GoPay (Midtrans)',
    category: 'ewallet',
    badge: 'Instan',
    description: 'Bayar dengan saldo GoPay melalui QR Code atau tautan aplikasi Gojek/GoPay.',
    paymentType: 'gopay',
    expiryMinutes: 15,
    simulatorPath: '/v2/deeplink/index',
    simulatorLabel: 'Midtrans GoPay Simulator',
    accentColor: '#00AED6'
  },
  {
    id: 'shopeepay',
    label: 'ShopeePay',
    shortLabel: 'ShopeePay',
    orderMethodLabel: 'ShopeePay (Midtrans)',
    category: 'ewallet',
    badge: 'Instan',
    description: 'Lanjutkan konfirmasi pembayaran langsung di aplikasi Shopee / ShopeePay.',
    paymentType: 'shopeepay',
    expiryMinutes: 15,
    simulatorPath: '/shopeepay/index',
    simulatorLabel: 'Midtrans ShopeePay Simulator',
    accentColor: '#EE4D2D'
  }
];

export function resolveEnabledMidtransChannels() {
  const rawFilter = (process.env.MIDTRANS_ENABLED_PAYMENTS || '').trim();
  const allowedIds = rawFilter
    ? new Set(rawFilter.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
    : null;

  const channels = allowedIds
    ? MIDTRANS_CHANNELS.filter((ch) => allowedIds.has(ch.id))
    : MIDTRANS_CHANNELS;

  const effectiveChannels = channels.length > 0 ? channels : MIDTRANS_CHANNELS;

  const groups = MIDTRANS_CATEGORY_META
    .map((meta) => ({
      ...meta,
      channels: effectiveChannels.filter((ch) => ch.category === meta.id)
    }))
    .filter((group) => group.channels.length > 0);

  return { channels: effectiveChannels, groups };
}

export function findMidtransChannelById(rawId) {
  const key = String(rawId || 'qris').trim().toLowerCase();
  const { channels } = resolveEnabledMidtransChannels();
  return (
    channels.find((ch) => ch.id === key) ||
    MIDTRANS_CHANNELS.find((ch) => ch.id === key) ||
    null
  );
}

export function normalizeMidtransExpiry(rawExpiry, fallbackMinutes = 15) {
  if (typeof rawExpiry === 'string' && rawExpiry.trim()) {
    const trimmed = rawExpiry.trim();
    // Midtrans Core API mengembalikan format "YYYY-MM-DD HH:mm:ss" dalam WIB (+07:00)
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
      return `${trimmed.replace(' ', 'T')}+07:00`;
    }
    return trimmed;
  }
  return new Date(Date.now() + fallbackMinutes * 60 * 1000).toISOString();
}

export function buildMidtransChargePayload(
  channel,
  { orderNumber, total, customerName, phone, email, midtransItems, callbackUrl = '' }
) {
  const basePayload = {
    payment_type: channel.paymentType,
    transaction_details: {
      order_id: orderNumber,
      gross_amount: total
    },
    customer_details: {
      first_name: String(customerName || 'Pelanggan').slice(0, 50),
      phone: String(phone || '').slice(0, 20),
      ...(email ? { email } : {})
    },
    item_details: midtransItems,
    custom_expiry: {
      expiry_duration: channel.expiryMinutes || 15,
      unit: 'minute'
    }
  };

  if (channel.paymentType === 'qris') {
    basePayload.qris = { acquirer: 'gopay' };
  } else if (channel.paymentType === 'bank_transfer') {
    basePayload.bank_transfer = { bank: channel.bank };
  } else if (channel.paymentType === 'echannel') {
    basePayload.echannel = {
      bill_info1: 'Belanja Knot & Bloom:',
      bill_info2: orderNumber
    };
  } else if (channel.paymentType === 'gopay') {
    basePayload.gopay = {
      enable_callback: Boolean(callbackUrl),
      ...(callbackUrl ? { callback_url: callbackUrl } : {})
    };
  } else if (channel.paymentType === 'shopeepay') {
    basePayload.shopeepay = {
      callback_url: callbackUrl || 'https://knoot-blom.vercel.app'
    };
  } else if (channel.paymentType === 'cstore') {
    basePayload.cstore = {
      store: channel.store,
      message: `Pesanan ${orderNumber}`
    };
  }

  return basePayload;
}

export function extractMidtransInstruction(channel, chargeData, { isProduction }) {
  const actions = Array.isArray(chargeData.actions) ? chargeData.actions : [];
  const qrV2Action = actions.find((a) => a.name === 'generate-qr-code-v2') || null;
  const qrV1Action = actions.find((a) => a.name === 'generate-qr-code') || null;
  const deeplinkAction = actions.find((a) => a.name === 'deeplink-redirect') || null;

  const vaEntry = Array.isArray(chargeData.va_numbers) ? chargeData.va_numbers[0] : null;
  const vaNumber = vaEntry?.va_number || chargeData.permata_va_number || null;
  const bankName = (vaEntry?.bank || channel.bank || '').toUpperCase() || null;

  const billerCode = chargeData.biller_code || null;
  const billKey = chargeData.bill_key || null;
  const paymentCode = chargeData.payment_code || null;

  const qrUrl = qrV2Action?.url || qrV1Action?.url || null;
  const qrDirectUrl = qrV1Action?.url || null;
  const qrString = chargeData.qr_string || null;
  const deeplinkUrl = deeplinkAction?.url || null;
  const expiryTime = normalizeMidtransExpiry(chargeData.expiry_time, channel.expiryMinutes);

  return {
    channelId: channel.id,
    channelLabel: channel.label,
    category: channel.category,
    paymentType: chargeData.payment_type || channel.paymentType,
    bank: bankName,
    vaNumber,
    billerCode,
    billKey,
    paymentCode,
    qrString,
    qrUrl,
    qrDirectUrl,
    deeplinkUrl,
    simulatorUrl: channel.simulatorPath ? `${SIMULATOR_ORIGIN}${channel.simulatorPath}` : SIMULATOR_ORIGIN,
    simulatorLabel: channel.simulatorLabel || 'Midtrans Payment Simulator',
    expiryTime,
    isSandbox: !isProduction
  };
}

export function encodePaymentInstructionForStorage(instruction) {
  if (!instruction) return null;
  if (
    instruction.channelId === 'qris' &&
    instruction.qrString &&
    !instruction.vaNumber &&
    !instruction.billKey &&
    !instruction.paymentCode
  ) {
    return instruction.qrString;
  }
  return JSON.stringify({
    kind: 'midtrans_instruction',
    ...instruction
  });
}


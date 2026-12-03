-- =====================================================================
-- KNOT & BLOOM — QRIS Midtrans (GoTo) Migration
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- =====================================================================

-- 1. Pastikan kolom pembayaran QRIS tersedia di tabel payments
CREATE TABLE IF NOT EXISTS public.payments (
  id                 UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id           UUID        NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider           TEXT        NOT NULL DEFAULT 'tunai',
  transaction_id     TEXT,
  payment_type       TEXT,
  transaction_status TEXT        NOT NULL DEFAULT 'belum_dibayar',
  gross_amount       NUMERIC     NOT NULL DEFAULT 0,
  qr_string          TEXT,
  qr_url             TEXT,
  expiry_time        TIMESTAMPTZ,
  paid_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS qr_string   TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS qr_url      TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS expiry_time TIMESTAMPTZ;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS paid_at     TIMESTAMPTZ;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ DEFAULT NOW();

-- 2. Pastikan payment_method & payment_status tersedia di orders
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'COD';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'belum_dibayar';

-- 3. Index untuk mempercepat lookup status berdasarkan transaction_id atau order_id
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_transaction_id ON public.payments(transaction_id);

-- 4. Row Level Security (RLS) pada tabel payments
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_select_own_payments" ON public.payments;
CREATE POLICY "customer_select_own_payments"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    order_id IN (
      SELECT id FROM public.orders WHERE user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "admin_select_all_payments" ON public.payments;
CREATE POLICY "admin_select_all_payments"
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_users au
      WHERE au.user_id = auth.uid()
    )
  );

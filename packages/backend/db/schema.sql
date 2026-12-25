-- Shaheen (شاهين) - Production PostgreSQL Database Schema
-- Covers RBAC, Libya Cities/Zones, Dynamic Pricing, Merchants, Orders, Dispatch, Ledger & Payouts

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users & Role-Based Access Control
CREATE TYPE user_role AS ENUM ('ADMIN', 'MERCHANT', 'COURIER', 'CUSTOMER');
CREATE TYPE vehicle_type AS ENUM ('BICYCLE', 'MOTORCYCLE', 'CAR');
CREATE TYPE order_status AS ENUM (
  'PENDING_MERCHANT',
  'ACCEPTED_BY_MERCHANT',
  'PREPARING',
  'READY_FOR_PICKUP',
  'COURIER_ASSIGNED',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED'
);
CREATE TYPE payment_method AS ENUM ('COD', 'BANK_TRANSFER', 'LOCAL_WALLET');
CREATE TYPE payment_status AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'SETTLED');
CREATE TYPE ledger_entry_type AS ENUM (
  'ORDER_GROSS',
  'PLATFORM_COMMISSION',
  'DELIVERY_FEE_TOTAL',
  'COURIER_PAYOUT',
  'COURIER_TIP',
  'MERCHANT_NET',
  'PROMO_DISCOUNT',
  'SETTLEMENT_PAYOUT'
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role user_role NOT NULL DEFAULT 'CUSTOMER',
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(24) UNIQUE NOT NULL,
  email VARCHAR(160) UNIQUE,
  password_hash TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(24) NOT NULL,
  code VARCHAR(8) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Libya Cities, Delivery Zones & Dynamic Pricing Rules
CREATE TABLE zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city_name_ar VARCHAR(80) NOT NULL,
  city_name_en VARCHAR(80) NOT NULL,
  zone_code VARCHAR(32) UNIQUE NOT NULL,
  center_lat DOUBLE PRECISION NOT NULL,
  center_lng DOUBLE PRECISION NOT NULL,
  radius_km DOUBLE PRECISION NOT NULL DEFAULT 15,
  base_fare_lyd NUMERIC(10, 2) NOT NULL DEFAULT 5.00,
  per_km_rate_lyd NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
  per_min_rate_lyd NUMERIC(10, 2) NOT NULL DEFAULT 0.25,
  min_fare_lyd NUMERIC(10, 2) NOT NULL DEFAULT 6.00,
  surge_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE platform_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  platform_name VARCHAR(60) NOT NULL DEFAULT 'Shaheen',
  currency VARCHAR(8) NOT NULL DEFAULT 'LYD',
  default_merchant_commission_pct NUMERIC(5, 2) NOT NULL DEFAULT 15.00,
  default_delivery_platform_cut_pct NUMERIC(5, 2) NOT NULL DEFAULT 20.00,
  tip_to_rider_pct NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
  peak_hours_json JSONB NOT NULL DEFAULT '[{"start":"12:00","end":"15:00","multiplier":1.20},{"start":"19:00","end":"23:00","multiplier":1.30}]',
  cod_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  bank_transfer_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  local_wallet_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Couriers / Riders
CREATE TABLE couriers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone_id UUID REFERENCES zones(id),
  vehicle vehicle_type NOT NULL DEFAULT 'MOTORCYCLE',
  plate_number VARCHAR(32),
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  current_lat DOUBLE PRECISION,
  current_lng DOUBLE PRECISION,
  wallet_balance_lyd NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_deliveries INTEGER NOT NULL DEFAULT 0,
  rating_avg NUMERIC(3, 2) NOT NULL DEFAULT 5.00,
  last_ping_at TIMESTAMPTZ
);

-- 4. Merchants / Stores & Menus
CREATE TABLE merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES zones(id),
  name_ar VARCHAR(140) NOT NULL,
  name_en VARCHAR(140),
  category VARCHAR(60) NOT NULL,
  address_text TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  commission_pct NUMERIC(5, 2),
  avg_prep_minutes INTEGER NOT NULL DEFAULT 20,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  rating_avg NUMERIC(3, 2) NOT NULL DEFAULT 5.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  name_ar VARCHAR(140) NOT NULL,
  description_ar TEXT,
  category VARCHAR(80),
  price_lyd NUMERIC(10, 2) NOT NULL,
  stock_qty INTEGER,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Promo Codes
CREATE TABLE promos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,
  discount_type VARCHAR(16) NOT NULL CHECK (discount_type IN ('PERCENT', 'FIXED')),
  discount_value NUMERIC(10, 2) NOT NULL,
  min_order_lyd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 6. Orders, Items, Dispatch Offers & Ratings
CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(24) UNIQUE NOT NULL,
  customer_id UUID NOT NULL REFERENCES users(id),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  courier_id UUID REFERENCES couriers(id),
  zone_id UUID NOT NULL REFERENCES zones(id),
  status order_status NOT NULL DEFAULT 'PENDING_MERCHANT',
  payment_method payment_method NOT NULL DEFAULT 'COD',
  payment_status payment_status NOT NULL DEFAULT 'PENDING',
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  dropoff_lat DOUBLE PRECISION NOT NULL,
  dropoff_lng DOUBLE PRECISION NOT NULL,
  dropoff_address TEXT NOT NULL,
  distance_km NUMERIC(8, 2) NOT NULL,
  eta_minutes INTEGER NOT NULL,
  vehicle_type vehicle_type NOT NULL DEFAULT 'MOTORCYCLE',
  surge_multiplier NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  subtotal_lyd NUMERIC(10, 2) NOT NULL,
  delivery_fee_lyd NUMERIC(10, 2) NOT NULL,
  tip_lyd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  promo_code VARCHAR(32),
  discount_lyd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  total_lyd NUMERIC(10, 2) NOT NULL,
  merchant_commission_lyd NUMERIC(10, 2) NOT NULL,
  platform_delivery_cut_lyd NUMERIC(10, 2) NOT NULL,
  courier_payout_lyd NUMERIC(10, 2) NOT NULL,
  merchant_net_lyd NUMERIC(10, 2) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id UUID REFERENCES menu_items(id),
  name_ar VARCHAR(140) NOT NULL,
  unit_price_lyd NUMERIC(10, 2) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total_lyd NUMERIC(10, 2) NOT NULL
);

CREATE TABLE dispatch_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  courier_id UUID NOT NULL REFERENCES couriers(id) ON DELETE CASCADE,
  offered_payout_lyd NUMERIC(10, 2) NOT NULL,
  tip_lyd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  status VARCHAR(20) NOT NULL DEFAULT 'OFFERED' CHECK (status IN ('OFFERED', 'ACCEPTED', 'REJECTED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES users(id),
  merchant_stars INTEGER CHECK (merchant_stars BETWEEN 1 AND 5),
  courier_stars INTEGER CHECK (courier_stars BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Full Owner Revenue Ledger & Settlement Logs
CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id),
  user_id UUID REFERENCES users(id),
  entry_type ledger_entry_type NOT NULL,
  amount_lyd NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'LYD',
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  role user_role NOT NULL,
  amount_lyd NUMERIC(12, 2) NOT NULL,
  method payment_method NOT NULL DEFAULT 'BANK_TRANSFER',
  reference VARCHAR(120),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL,
  target_url TEXT NOT NULL,
  events_json JSONB NOT NULL DEFAULT '["order.created","order.status_changed","dispatch.offered"]',
  secret VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_merchant ON orders(merchant_id);
CREATE INDEX idx_orders_courier ON orders(courier_id);
CREATE INDEX idx_ledger_created ON ledger_entries(created_at DESC);

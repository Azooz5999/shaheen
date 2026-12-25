const express = require('express');
const { db, genId } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { calculateDeliveryQuote, round2 } = require('../services/pricing');
const { dispatchOrderToNearbyCouriers } = require('../services/dispatch');
const { recordOrderLedger } = require('../services/payments');
const { emitWebhook, sendPushNotification } = require('../services/integrations');

const router = express.Router();

// Public dynamic pricing quote endpoint (used before checkout)
router.post('/quote', (req, res) => {
  const { merchant_id, dropoff_lat, dropoff_lng, vehicle_type = 'MOTORCYCLE', tip_lyd = 0, subtotal_lyd = 0, promo_code } = req.body;
  const merchant = db.data.merchants.find((m) => m.id === merchant_id) || db.data.merchants[0];
  if (!merchant) return res.status(404).json({ error: 'المتجر غير موجود' });

  const dLat = Number(dropoff_lat ?? merchant.lat + 0.025);
  const dLng = Number(dropoff_lng ?? merchant.lng + 0.022);

  const quote = calculateDeliveryQuote({
    pickupLat: merchant.lat,
    pickupLng: merchant.lng,
    dropoffLat: dLat,
    dropoffLng: dLng,
    zoneId: merchant.zone_id,
    vehicleType: vehicle_type,
    tipLyd: Number(tip_lyd) || 0,
    subtotalLyd: Number(subtotal_lyd) || 0,
    merchantCommissionPct: merchant.commission_pct,
  });

  let discountLyd = 0;
  if (promo_code) {
    const promo = db.data.promos.find(
      (p) => p.code.toUpperCase() === String(promo_code).toUpperCase() && p.is_active
    );
    if (promo && Number(subtotal_lyd) >= Number(promo.min_order_lyd || 0)) {
      discountLyd =
        promo.discount_type === 'PERCENT'
          ? round2((Number(subtotal_lyd) * Number(promo.discount_value)) / 100)
          : round2(Number(promo.discount_value));
    }
  }

  return res.json({
    quote: {
      ...quote,
      subtotal_lyd: round2(subtotal_lyd),
      discount_lyd: discountLyd,
      total_lyd: round2(Math.max(0, Number(subtotal_lyd) + quote.delivery_fee_lyd + quote.tip_lyd - discountLyd)),
    },
  });
});

// Create order
router.post('/', authenticate, (req, res) => {
  const {
    merchant_id,
    items = [],
    dropoff_address,
    dropoff_lat,
    dropoff_lng,
    vehicle_type = 'MOTORCYCLE',
    payment_method = 'COD',
    tip_lyd = 0,
    promo_code,
    notes = '',
  } = req.body;

  const merchant = db.data.merchants.find((m) => m.id === merchant_id);
  if (!merchant) return res.status(404).json({ error: 'المتجر غير موجود' });
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'السلة فارغة' });
  }

  const normalizedItems = items.map((entry) => {
    const catalogItem = merchant.items.find((i) => i.id === entry.item_id || i.id === entry.id);
    const unitPrice = catalogItem ? Number(catalogItem.price_lyd) : Number(entry.price_lyd || 0);
    const qty = Math.max(1, Number(entry.quantity || entry.qty || 1));
    return {
      item_id: catalogItem ? catalogItem.id : entry.item_id,
      name_ar: catalogItem ? catalogItem.name_ar : entry.name_ar || 'صنف',
      unit_price_lyd: round2(unitPrice),
      quantity: qty,
      line_total_lyd: round2(unitPrice * qty),
    };
  });

  const subtotalLyd = round2(normalizedItems.reduce((sum, i) => sum + i.line_total_lyd, 0));
  const dLat = Number(dropoff_lat ?? merchant.lat + 0.024);
  const dLng = Number(dropoff_lng ?? merchant.lng + 0.019);

  const quote = calculateDeliveryQuote({
    pickupLat: merchant.lat,
    pickupLng: merchant.lng,
    dropoffLat: dLat,
    dropoffLng: dLng,
    zoneId: merchant.zone_id,
    vehicleType: vehicle_type,
    tipLyd: Number(tip_lyd) || 0,
    subtotalLyd,
    merchantCommissionPct: merchant.commission_pct,
  });

  let discountLyd = 0;
  let appliedPromo = null;
  if (promo_code) {
    const promo = db.data.promos.find(
      (p) => p.code.toUpperCase() === String(promo_code).toUpperCase() && p.is_active
    );
    if (promo && subtotalLyd >= Number(promo.min_order_lyd || 0)) {
      discountLyd =
        promo.discount_type === 'PERCENT'
          ? round2((subtotalLyd * Number(promo.discount_value)) / 100)
          : round2(Number(promo.discount_value));
      appliedPromo = promo.code;
      promo.used_count = Number(promo.used_count || 0) + 1;
    }
  }

  const order = {
    id: genId('ord'),
    order_number: `SH-${String(Date.now()).slice(-6)}`,
    customer_id: req.user.sub,
    customer_name: req.user.name,
    merchant_id: merchant.id,
    merchant_name_ar: merchant.name_ar,
    courier_id: null,
    zone_id: merchant.zone_id,
    status: 'PENDING_MERCHANT',
    payment_method,
    payment_status: 'PENDING',
    pickup_lat: merchant.lat,
    pickup_lng: merchant.lng,
    dropoff_lat: dLat,
    dropoff_lng: dLng,
    dropoff_address: dropoff_address || 'عنوان داخل نطاق التغطية',
    items: normalizedItems,
    distance_km: quote.distance_km,
    eta_minutes: quote.eta_minutes,
    vehicle_type,
    surge_multiplier: quote.surge_multiplier,
    subtotal_lyd: subtotalLyd,
    delivery_fee_lyd: quote.delivery_fee_lyd,
    tip_lyd: quote.tip_lyd,
    promo_code: appliedPromo,
    discount_lyd: discountLyd,
    total_lyd: round2(Math.max(0, subtotalLyd + quote.delivery_fee_lyd + quote.tip_lyd - discountLyd)),
    merchant_commission_lyd: quote.merchant_commission_lyd,
    platform_delivery_cut_lyd: quote.platform_delivery_cut_lyd,
    courier_payout_lyd: quote.courier_payout_lyd,
    merchant_net_lyd: quote.merchant_net_lyd,
    notes,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  db.data.orders.unshift(order);
  db.commit();

  const io = req.app.get('io');
  if (io) io.emit('order:created', order);
  emitWebhook('order.created', order).catch(() => {});
  sendPushNotification({
    userId: merchant.owner_user_id,
    title: 'طلب جديد على شاهين',
    body: `الطلب ${order.order_number} بقيمة ${order.subtotal_lyd} د.ل`,
    data: { order_id: order.id },
  });

  return res.status(201).json({ order });
});

// List orders scoped by role
router.get('/', authenticate, (req, res) => {
  let orders = db.data.orders;
  if (req.user.role === 'CUSTOMER') {
    orders = orders.filter((o) => o.customer_id === req.user.sub);
  } else if (req.user.role === 'COURIER') {
    const courier = db.data.couriers.find((c) => c.user_id === req.user.sub);
    orders = courier ? orders.filter((o) => o.courier_id === courier.id) : [];
  }
  return res.json({ orders });
});

// Status transitions (Merchant / Courier / Admin)
router.patch('/:id/status', authenticate, requireRole('MERCHANT', 'COURIER', 'ADMIN'), (req, res) => {
  const order = db.data.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'الطلب غير موجود' });

  const { status } = req.body;
  const allowed = [
    'ACCEPTED_BY_MERCHANT',
    'PREPARING',
    'READY_FOR_PICKUP',
    'PICKED_UP',
    'DELIVERED',
    'CANCELLED',
  ];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'حالة الطلب غير صالحة' });
  }

  order.status = status;
  order.updated_at = new Date().toISOString();

  const io = req.app.get('io');
  let dispatch_offers = [];

  if (status === 'ACCEPTED_BY_MERCHANT' || status === 'READY_FOR_PICKUP') {
    if (!order.courier_id) {
      dispatch_offers = dispatchOrderToNearbyCouriers(order, io);
    }
  }

  if (status === 'DELIVERED') {
    order.payment_status = 'PAID';
    recordOrderLedger(order);
  }

  db.commit();
  if (io) io.emit('order:updated', order);
  emitWebhook('order.status_changed', { order_id: order.id, status }).catch(() => {});

  return res.json({ order, dispatch_offers });
});

// Customer rating
router.post('/:id/rate', authenticate, (req, res) => {
  const order = db.data.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'الطلب غير موجود' });
  const rating = {
    id: genId('rat'),
    order_id: order.id,
    customer_id: req.user.sub,
    merchant_stars: Number(req.body.merchant_stars || 5),
    courier_stars: Number(req.body.courier_stars || 5),
    comment: req.body.comment || '',
    created_at: new Date().toISOString(),
  };
  db.data.ratings.push(rating);
  db.commit();
  return res.status(201).json({ rating });
});

module.exports = router;

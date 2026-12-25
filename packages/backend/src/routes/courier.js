const express = require('express');
const { db } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

function getCourierForUser(user) {
  return db.data.couriers.find((c) => c.user_id === user.sub) || db.data.couriers[0];
}

router.post('/toggle-online', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  if (!courier) return res.status(404).json({ error: 'ملف المندوب غير موجود' });
  courier.is_online = Boolean(req.body.is_online);
  courier.last_ping_at = new Date().toISOString();
  db.commit();
  return res.json({ courier });
});

router.post('/location', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  if (!courier) return res.status(404).json({ error: 'ملف المندوب غير موجود' });
  courier.current_lat = Number(req.body.lat);
  courier.current_lng = Number(req.body.lng);
  courier.last_ping_at = new Date().toISOString();
  db.commit();

  const io = req.app.get('io');
  if (io) {
    io.emit('courier:location', {
      courier_id: courier.id,
      name: courier.name,
      lat: courier.current_lat,
      lng: courier.current_lng,
      updated_at: courier.last_ping_at,
    });
  }
  return res.json({ ok: true, courier });
});

router.get('/offers', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  const offers = db.data.dispatch_offers.filter(
    (o) => (req.user.role === 'ADMIN' || o.courier_id === courier?.id) && o.status === 'OFFERED'
  );
  return res.json({ offers, courier });
});

router.post('/offers/:offerId/respond', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const { action } = req.body; // "ACCEPT" | "REJECT"
  const offer = db.data.dispatch_offers.find((o) => o.id === req.params.offerId);
  if (!offer) return res.status(404).json({ error: 'عرض التوصيل غير موجود' });

  const order = db.data.orders.find((o) => o.id === offer.order_id);
  if (!order) return res.status(404).json({ error: 'الطلب غير موجود' });

  if (action === 'ACCEPT') {
    if (order.courier_id) {
      return res.status(409).json({ error: 'تم قبول هذا الطلب من مندوب آخر' });
    }
    offer.status = 'ACCEPTED';
    order.courier_id = offer.courier_id;
    order.status = 'COURIER_ASSIGNED';
    order.updated_at = new Date().toISOString();

    db.data.dispatch_offers
      .filter((o) => o.order_id === order.id && o.id !== offer.id)
      .forEach((o) => {
        o.status = 'EXPIRED';
      });
  } else {
    offer.status = 'REJECTED';
  }

  db.commit();
  const io = req.app.get('io');
  if (io) io.emit('order:updated', order);
  return res.json({ offer, order });
});

router.get('/wallet', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  const payouts = db.data.payouts.filter((p) => p.user_id === courier?.user_id);
  return res.json({
    wallet_balance_lyd: courier?.wallet_balance_lyd || 0,
    total_deliveries: courier?.total_deliveries || 0,
    payouts,
  });
});

router.get('/subscriptions', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  const plans = [
    { id: 'plan_weekly', name_ar: 'شاهين برو — أسبوعي', price_lyd: 25, days: 7, commission_pct: 0 },
    { id: 'plan_monthly', name_ar: 'شاهين برو — شهري', price_lyd: 80, days: 30, commission_pct: 0 },
  ];
  return res.json({
    plans,
    active_subscription: courier?.subscription || null,
  });
});

router.post('/subscriptions/activate', authenticate, requireRole('COURIER', 'ADMIN'), (req, res) => {
  const courier = getCourierForUser(req.user);
  if (!courier) return res.status(404).json({ error: 'ملف السائق غير موجود' });
  const { plan_id = 'plan_monthly' } = req.body;
  const days = plan_id === 'plan_weekly' ? 7 : 30;
  const price_lyd = plan_id === 'plan_weekly' ? 25 : 80;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  courier.subscription = {
    plan_id,
    price_lyd,
    commission_pct: 0,
    status: 'ACTIVE',
    started_at: new Date().toISOString(),
    expires_at: expiresAt,
  };
  db.commit();
  return res.json({
    ok: true,
    subscription: courier.subscription,
    message: `تم تفعيل اشتراك السائق (${days} يوم) بعمولة 0%!`,
  });
});

module.exports = router;

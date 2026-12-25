const express = require('express');
const { db, genId } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { round2 } = require('../services/pricing');

const router = express.Router();

// Single super-admin owner control over everything
router.use(authenticate, requireRole('ADMIN'));

router.get('/overview', (req, res) => {
  const orders = db.data.orders;
  const gmv = round2(orders.reduce((s, o) => s + Number(o.total_lyd || 0), 0));
  const platformRevenue = round2(
    db.data.ledger_entries
      .filter((e) => e.entry_type === 'PLATFORM_COMMISSION')
      .reduce((s, e) => s + Number(e.amount_lyd || 0), 0)
  );
  const courierPayouts = round2(
    db.data.ledger_entries
      .filter((e) => e.entry_type === 'COURIER_PAYOUT')
      .reduce((s, e) => s + Number(e.amount_lyd || 0), 0)
  );

  res.json({
    stats: {
      total_orders: orders.length,
      active_orders: orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status)).length,
      delivered_orders: orders.filter((o) => o.status === 'DELIVERED').length,
      online_couriers: db.data.couriers.filter((c) => c.is_online).length,
      total_merchants: db.data.merchants.length,
      total_users: db.data.users.length,
      gmv_lyd: gmv,
      platform_revenue_lyd: platformRevenue,
      courier_payouts_lyd: courierPayouts,
    },
    settings: db.data.settings,
    zones: db.data.zones,
    couriers: db.data.couriers,
    merchants: db.data.merchants,
    promos: db.data.promos,
    webhooks: db.data.webhooks,
    recent_ledger: db.data.ledger_entries.slice(-30).reverse(),
  });
});

router.patch('/settings', (req, res) => {
  Object.assign(db.data.settings, req.body, { updated_at: new Date().toISOString() });
  db.commit();
  res.json({ settings: db.data.settings });
});

router.patch('/zones/:id', (req, res) => {
  const zone = db.data.zones.find((z) => z.id === req.params.id);
  if (!zone) return res.status(404).json({ error: 'المنطقة غير موجودة' });
  Object.assign(zone, req.body);
  db.commit();
  res.json({ zone });
});

router.post('/promos', (req, res) => {
  const { code, discount_type = 'PERCENT', discount_value = 10, min_order_lyd = 0 } = req.body;
  if (!code) return res.status(400).json({ error: 'رمز الكوبون مطلوب' });
  const promo = {
    id: genId('prm'),
    code: String(code).toUpperCase(),
    discount_type,
    discount_value: Number(discount_value),
    min_order_lyd: Number(min_order_lyd),
    used_count: 0,
    is_active: true,
  };
  db.data.promos.push(promo);
  db.commit();
  res.status(201).json({ promo });
});

router.post('/payouts', (req, res) => {
  const { user_id, role = 'COURIER', amount_lyd, method = 'BANK_TRANSFER', reference = '' } = req.body;
  const payout = {
    id: genId('pay'),
    user_id,
    role,
    amount_lyd: round2(Number(amount_lyd || 0)),
    method,
    reference,
    status: 'PAID',
    created_at: new Date().toISOString(),
  };
  db.data.payouts.push(payout);
  db.data.ledger_entries.push({
    id: genId('ldg'),
    order_id: null,
    user_id,
    entry_type: 'SETTLEMENT_PAYOUT',
    amount_lyd: payout.amount_lyd,
    currency: 'LYD',
    description: `تسوية مالية (${method}) مرجع: ${reference}`,
    created_at: payout.created_at,
  });
  db.commit();
  res.status(201).json({ payout });
});

router.post('/webhooks', (req, res) => {
  const { name, target_url, events = ['order.created', 'order.status_changed', 'dispatch.offered'] } = req.body;
  if (!target_url) return res.status(400).json({ error: 'رابط الويب هوك مطلوب' });
  const webhook = {
    id: genId('whk'),
    name: name || 'Automation Agent',
    target_url,
    events,
    secret: genId('sec'),
    is_active: true,
    created_at: new Date().toISOString(),
  };
  db.data.webhooks.push(webhook);
  db.commit();
  res.status(201).json({ webhook });
});

module.exports = router;

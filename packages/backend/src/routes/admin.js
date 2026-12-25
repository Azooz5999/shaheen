const express = require('express');
const { db, genId } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { round2 } = require('../services/pricing');
const { suggestSmartBatches } = require('../services/dispatch');
const { sendPushNotification } = require('../services/integrations');

const router = express.Router();

// Single super-admin owner control over everything
router.use(authenticate, requireRole('ADMIN'));

function ensureExtraCollections() {
  if (!Array.isArray(db.data.challenges)) {
    db.data.challenges = [
      {
        id: 'chl_weekly_50',
        title_ar: 'تحدي الأسبوع: 50 توصيلة',
        target_orders: 50,
        bonus_lyd: 75,
        period: 'WEEKLY',
        is_active: true,
      },
    ];
  }
  if (!Array.isArray(db.data.support_tickets)) db.data.support_tickets = [];
  if (!Array.isArray(db.data.chat_messages)) db.data.chat_messages = [];
  if (!Array.isArray(db.data.campaigns)) db.data.campaigns = [];
}

router.get('/overview', (req, res) => {
  ensureExtraCollections();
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
  const codTotal = round2(
    orders.filter((o) => o.payment_method === 'COD').reduce((s, o) => s + Number(o.total_lyd || 0), 0)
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
      cod_cash_collected_lyd: codTotal,
      platform_revenue_lyd: platformRevenue,
      courier_payouts_lyd: courierPayouts,
    },
    settings: db.data.settings,
    zones: db.data.zones,
    couriers: db.data.couriers,
    merchants: db.data.merchants,
    promos: db.data.promos,
    challenges: db.data.challenges,
    support_tickets: db.data.support_tickets.slice(-20).reverse(),
    campaigns: db.data.campaigns.slice(-20).reverse(),
    webhooks: db.data.webhooks,
    recent_ledger: db.data.ledger_entries.slice(-30).reverse(),
  });
});

// 1. Live Operations: Map couriers, active orders, and smart batching suggestions
router.get('/live-ops', (req, res) => {
  const activeOrders = db.data.orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
  const couriers = db.data.couriers.map((c) => {
    const active = activeOrders.find((o) => o.courier_id === c.id);
    const live_status = !c.is_online
      ? 'OFFLINE'
      : !active
      ? 'AVAILABLE'
      : active.status === 'PICKED_UP'
      ? 'TO_CUSTOMER'
      : 'TO_MERCHANT';
    return {
      ...c,
      live_status,
      active_order_id: active?.id || null,
      active_order_number: active?.order_number || null,
    };
  });

  res.json({
    couriers,
    active_orders: activeOrders,
    smart_batches: suggestSmartBatches(),
  });
});

// Manual override: emergency courier reassignment
router.post('/orders/:id/reassign', (req, res) => {
  const order = db.data.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'الطلب غير موجود' });
  const courier = db.data.couriers.find((c) => c.id === req.body.courier_id);
  if (!courier) return res.status(404).json({ error: 'المندوب غير موجود' });

  order.courier_id = courier.id;
  order.status = 'COURIER_ASSIGNED';
  order.updated_at = new Date().toISOString();
  db.commit();

  const io = req.app.get('io');
  if (io) io.emit('order:updated', order);
  return res.json({ ok: true, order, courier });
});

// Apply Smart Batching: assign 2+ orders to one courier
router.post('/orders/batch', (req, res) => {
  const { order_ids = [], courier_id } = req.body;
  const courier = db.data.couriers.find((c) => c.id === courier_id);
  if (!courier) return res.status(404).json({ error: 'المندوب غير موجود' });
  if (!Array.isArray(order_ids) || order_ids.length < 2) {
    return res.status(400).json({ error: 'اختر طلبين على الأقل للتجميع الذكي' });
  }

  const batchId = genId('bat');
  const updated = [];
  for (const id of order_ids) {
    const order = db.data.orders.find((o) => o.id === id);
    if (order) {
      order.batch_id = batchId;
      order.courier_id = courier.id;
      order.status = 'COURIER_ASSIGNED';
      order.updated_at = new Date().toISOString();
      updated.push(order);
    }
  }
  db.commit();
  return res.json({ ok: true, batch_id: batchId, orders_count: updated.length, orders: updated });
});

// 2. Finance, Settings, Zones, Promos, Payouts & Automated Statements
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

router.get('/statements', (req, res) => {
  const codTotal = round2(
    db.data.orders.filter((o) => o.payment_method === 'COD').reduce((s, o) => s + Number(o.total_lyd || 0), 0)
  );
  const digitalTotal = round2(
    db.data.orders.filter((o) => o.payment_method !== 'COD').reduce((s, o) => s + Number(o.total_lyd || 0), 0)
  );
  res.json({
    summary: {
      currency: 'LYD',
      cod_cash_lyd: codTotal,
      digital_payments_lyd: digitalTotal,
      total_payouts_lyd: round2(db.data.payouts.reduce((s, p) => s + Number(p.amount_lyd || 0), 0)),
    },
    payouts: db.data.payouts.slice(-50).reverse(),
    ledger: db.data.ledger_entries.slice(-50).reverse(),
  });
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

// 3. Gamification Challenges, Support Chat & Targeted Push Campaigns
router.get('/challenges', (req, res) => {
  ensureExtraCollections();
  res.json({ challenges: db.data.challenges });
});

router.post('/challenges', (req, res) => {
  ensureExtraCollections();
  const { title_ar, target_orders = 50, bonus_lyd = 75, period = 'WEEKLY' } = req.body;
  const challenge = {
    id: genId('chl'),
    title_ar: title_ar || `تحدي ${target_orders} طلب`,
    target_orders: Number(target_orders),
    bonus_lyd: round2(Number(bonus_lyd)),
    period,
    is_active: true,
    created_at: new Date().toISOString(),
  };
  db.data.challenges.push(challenge);
  db.commit();
  res.status(201).json({ challenge });
});

router.get('/support', (req, res) => {
  ensureExtraCollections();
  res.json({ tickets: db.data.support_tickets.slice(-50).reverse() });
});

router.post('/support/:ticketId/reply', (req, res) => {
  ensureExtraCollections();
  const ticket = db.data.support_tickets.find((t) => t.id === req.params.ticketId);
  if (!ticket) return res.status(404).json({ error: 'التذكرة غير موجودة' });
  const { message, compensate_lyd = 0, close = false } = req.body;
  if (message) {
    ticket.messages.push({ sender: 'ADMIN', text: message, at: new Date().toISOString() });
  }
  if (Number(compensate_lyd) > 0) {
    db.data.ledger_entries.push({
      id: genId('ldg'),
      order_id: ticket.order_id || null,
      user_id: ticket.user_id,
      entry_type: 'PROMO_DISCOUNT',
      amount_lyd: round2(Number(compensate_lyd)),
      currency: 'LYD',
      description: `تعويض دعم فني للتذكرة ${ticket.id}`,
      created_at: new Date().toISOString(),
    });
  }
  if (close) ticket.status = 'CLOSED';
  db.commit();
  res.json({ ok: true, ticket });
});

router.post('/campaigns/push', (req, res) => {
  ensureExtraCollections();
  const { title, body, target_role = 'ALL', zone_id = null } = req.body;
  if (!title || !body) return res.status(400).json({ error: 'العنوان ونص الإشعار مطلوبان' });
  const campaign = {
    id: genId('cmp'),
    title,
    body,
    target_role,
    zone_id,
    sent_at: new Date().toISOString(),
    delivery: sendPushNotification({ userId: target_role, title, body, data: { zone_id } }),
  };
  db.data.campaigns.push(campaign);
  db.commit();
  res.status(201).json({ campaign });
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

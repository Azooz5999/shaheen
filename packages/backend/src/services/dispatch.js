const { db, genId } = require('../config/db');
const { haversineDistanceKm } = require('./pricing');
const { emitWebhook } = require('./integrations');

function findNearbyCouriers(lat, lng, maxRadiusKm = 15) {
  return db.data.couriers
    .filter((c) => c.is_online && c.is_approved && c.current_lat != null && c.current_lng != null)
    .map((c) => ({
      ...c,
      distance_to_pickup_km: haversineDistanceKm(c.current_lat, c.current_lng, lat, lng),
    }))
    .filter((c) => c.distance_to_pickup_km <= maxRadiusKm)
    .sort((a, b) => a.distance_to_pickup_km - b.distance_to_pickup_km);
}

/**
 * Auto-dispatching with configurable 15-25s countdown timer per offer.
 */
function dispatchOrderToNearbyCouriers(order, io, countdownSeconds = 20) {
  const candidates = findNearbyCouriers(order.pickup_lat, order.pickup_lng, 25);
  const offers = [];
  const ttl = Math.min(25, Math.max(15, Number(countdownSeconds) || 20));
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  for (const courier of candidates.slice(0, 5)) {
    const offer = {
      id: genId('off'),
      order_id: order.id,
      order_number: order.order_number,
      courier_id: courier.id,
      merchant_id: order.merchant_id,
      dropoff_address: order.dropoff_address,
      distance_km: order.distance_km,
      distance_to_pickup_km: courier.distance_to_pickup_km,
      offered_payout_lyd: order.courier_payout_lyd,
      tip_lyd: order.tip_lyd,
      countdown_seconds: ttl,
      status: 'OFFERED',
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };
    db.data.dispatch_offers.push(offer);
    offers.push(offer);

    if (io) {
      io.to(`courier:${courier.id}`).emit('dispatch:offer', offer);
      io.emit('dispatch:new', offer);
    }
  }

  db.commit();
  if (offers.length > 0) {
    emitWebhook('dispatch.offered', { order_id: order.id, offers_count: offers.length, ttl }).catch(() => {});
  }
  return offers;
}

/**
 * Smart Batching: finds 2+ pending/ready orders from the same merchant or zone
 * heading in the same area so a single courier can deliver them together.
 */
function suggestSmartBatches() {
  const eligible = db.data.orders.filter((o) =>
    ['PENDING_MERCHANT', 'ACCEPTED_BY_MERCHANT', 'PREPARING', 'READY_FOR_PICKUP'].includes(o.status) &&
    !o.courier_id
  );
  const groups = {};
  for (const order of eligible) {
    const key = `${order.zone_id}:${order.merchant_id}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(order);
  }
  return Object.entries(groups)
    .filter(([, list]) => list.length >= 2)
    .map(([key, list]) => ({
      batch_key: key,
      merchant_id: list[0].merchant_id,
      merchant_name_ar: list[0].merchant_name_ar,
      zone_id: list[0].zone_id,
      order_ids: list.map((o) => o.id),
      order_numbers: list.map((o) => o.order_number),
      combined_payout_lyd: Number(
        list.reduce((s, o) => s + Number(o.courier_payout_lyd || 0), 0).toFixed(2)
      ),
    }));
}

module.exports = { findNearbyCouriers, dispatchOrderToNearbyCouriers, suggestSmartBatches };

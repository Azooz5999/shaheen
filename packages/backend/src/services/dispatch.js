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

function dispatchOrderToNearbyCouriers(order, io) {
  const candidates = findNearbyCouriers(order.pickup_lat, order.pickup_lng, 25);
  const offers = [];
  const expiresAt = new Date(Date.now() + 90 * 1000).toISOString();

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
    emitWebhook('dispatch.offered', { order_id: order.id, offers_count: offers.length }).catch(() => {});
  }
  return offers;
}

module.exports = { findNearbyCouriers, dispatchOrderToNearbyCouriers };

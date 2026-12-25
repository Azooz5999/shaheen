const { db } = require('../config/db');

const VEHICLE_CONFIG = {
  BICYCLE: { multiplier: 0.9, avgSpeedKmh: 15, label_ar: 'دراجة هوائية' },
  MOTORCYCLE: { multiplier: 1.0, avgSpeedKmh: 35, label_ar: 'دراجة نارية' },
  CAR: { multiplier: 1.35, avgSpeedKmh: 40, label_ar: 'سيارة' },
};

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

function getPeakMultiplier(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const now = `${hh}:${mm}`;
  const peakHours = db.data.settings.peak_hours || [];
  for (const window of peakHours) {
    if (now >= window.start && now <= window.end) {
      return Number(window.multiplier) || 1.0;
    }
  }
  return 1.0;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function calculateDeliveryQuote({
  pickupLat,
  pickupLng,
  dropoffLat,
  dropoffLng,
  zoneId,
  vehicleType = 'MOTORCYCLE',
  tipLyd = 0,
  subtotalLyd = 0,
  merchantCommissionPct = null,
  driverHasSubscription = false,
}) {
  const zone =
    db.data.zones.find((z) => z.id === zoneId) ||
    db.data.zones.find((z) => z.is_active) ||
    db.data.zones[0];

  const vehicle = VEHICLE_CONFIG[vehicleType] || VEHICLE_CONFIG.MOTORCYCLE;
  const distanceKm = haversineDistanceKm(pickupLat, pickupLng, dropoffLat, dropoffLng);
  // Add modest urban routing factor (1.25x straight-line distance)
  const routeDistanceKm = round2(Math.max(0.5, distanceKm * 1.25));
  const etaMinutes = Math.max(8, Math.round((routeDistanceKm / vehicle.avgSpeedKmh) * 60) + 5);

  const peakMultiplier = getPeakMultiplier();
  const zoneSurge = Number(zone.surge_multiplier) || 1.0;
  const surgeMultiplier = round2(Math.max(zoneSurge, peakMultiplier));

  const rawFare =
    Number(zone.base_fare_lyd) +
    routeDistanceKm * Number(zone.per_km_rate_lyd) +
    etaMinutes * Number(zone.per_min_rate_lyd);

  const deliveryFeeLyd = round2(
    Math.max(Number(zone.min_fare_lyd), rawFare * vehicle.multiplier * surgeMultiplier)
  );

  const cleanTip = round2(Math.max(0, Number(tipLyd) || 0));
  const transparentServiceFeeLyd = round2(Number(db.data.settings.transparent_service_fee_lyd ?? 1.0));
  const platformDeliveryCutPct = driverHasSubscription
    ? 0
    : Number(db.data.settings.default_delivery_platform_cut_pct ?? 20);
  const tipToRiderPct = Number(db.data.settings.tip_to_rider_pct ?? 100);

  const platformDeliveryCutLyd = round2(deliveryFeeLyd * (platformDeliveryCutPct / 100));
  const courierBasePayoutLyd = round2(deliveryFeeLyd - platformDeliveryCutLyd);
  const tipToRiderLyd = round2(cleanTip * (tipToRiderPct / 100));
  const courierTotalPayoutLyd = round2(courierBasePayoutLyd + tipToRiderLyd);

  const commissionPct =
    merchantCommissionPct != null
      ? Number(merchantCommissionPct)
      : Number(db.data.settings.default_merchant_commission_pct ?? 15);
  const merchantCommissionLyd = round2(Number(subtotalLyd) * (commissionPct / 100));
  const merchantNetLyd = round2(Number(subtotalLyd) - merchantCommissionLyd);

  return {
    currency: db.data.settings.currency || 'LYD',
    zone_id: zone.id,
    zone_name_ar: zone.city_name_ar,
    vehicle_type: vehicleType,
    vehicle_label_ar: vehicle.label_ar,
    distance_km: routeDistanceKm,
    eta_minutes: etaMinutes,
    surge_multiplier: surgeMultiplier,
    delivery_fee_lyd: deliveryFeeLyd,
    transparent_service_fee_lyd: transparentServiceFeeLyd,
    driver_subscription_applied: Boolean(driverHasSubscription),
    tip_lyd: cleanTip,
    courier_base_payout_lyd: courierBasePayoutLyd,
    courier_payout_lyd: courierTotalPayoutLyd,
    platform_delivery_cut_lyd: platformDeliveryCutLyd,
    merchant_commission_pct: commissionPct,
    merchant_commission_lyd: merchantCommissionLyd,
    merchant_net_lyd: merchantNetLyd,
    platform_total_revenue_lyd: round2(platformDeliveryCutLyd + merchantCommissionLyd + transparentServiceFeeLyd),
  };
}

module.exports = { haversineDistanceKm, calculateDeliveryQuote, VEHICLE_CONFIG, round2 };

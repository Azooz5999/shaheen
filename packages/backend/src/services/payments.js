const { db, genId } = require('../config/db');
const { round2 } = require('./pricing');

function recordOrderLedger(order) {
  const now = new Date().toISOString();
  const entries = [
    {
      id: genId('ldg'),
      order_id: order.id,
      user_id: order.customer_id,
      entry_type: 'ORDER_GROSS',
      amount_lyd: round2(order.total_lyd),
      currency: 'LYD',
      description: `إجمالي الطلب ${order.order_number}`,
      created_at: now,
    },
    {
      id: genId('ldg'),
      order_id: order.id,
      user_id: 'usr_admin',
      entry_type: 'PLATFORM_COMMISSION',
      amount_lyd: round2(order.merchant_commission_lyd + order.platform_delivery_cut_lyd),
      currency: 'LYD',
      description: `عمولة المنصة للطلب ${order.order_number} (عمولة متجر + حصة توصيل)`,
      created_at: now,
    },
    {
      id: genId('ldg'),
      order_id: order.id,
      user_id: order.merchant_id,
      entry_type: 'MERCHANT_NET',
      amount_lyd: round2(order.merchant_net_lyd),
      currency: 'LYD',
      description: `صافي التاجر للطلب ${order.order_number}`,
      created_at: now,
    },
  ];

  if (order.courier_id) {
    entries.push({
      id: genId('ldg'),
      order_id: order.id,
      user_id: order.courier_id,
      entry_type: 'COURIER_PAYOUT',
      amount_lyd: round2(order.courier_payout_lyd),
      currency: 'LYD',
      description: `مستحقات المندوب (شاملة الإكرامية 100%) للطلب ${order.order_number}`,
      created_at: now,
    });
    const courier = db.data.couriers.find((c) => c.id === order.courier_id);
    if (courier) {
      courier.wallet_balance_lyd = round2(Number(courier.wallet_balance_lyd || 0) + Number(order.courier_payout_lyd));
      courier.total_deliveries = Number(courier.total_deliveries || 0) + 1;
    }
  }

  db.data.ledger_entries.push(...entries);
  db.commit();
  return entries;
}

module.exports = { recordOrderLedger };

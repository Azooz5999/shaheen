const express = require('express');
const crypto = require('crypto');
const { db, genId } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { round2 } = require('../services/pricing');

const router = express.Router();

const LIBYAN_PROVIDERS = [
  { id: 'COD', name_ar: 'الدفع عند الاستلام (كاش)', type: 'CASH', enabled: true },
  { id: 'ONEPAY', name_ar: 'وان باي (OnePay)', type: 'GATEWAY', env_key: 'ONEPAY_API_KEY', enabled: true },
  { id: 'QR_PAY', name_ar: 'الدفع عبر رمز QR (كي آر)', type: 'QR', env_key: 'QR_MERCHANT_ID', enabled: true },
  { id: 'LIBYAN_BANK', name_ar: 'تحويل مصرفي ليبي (الجمهورية / التجاري / الوحدة / شمال أفريقيا)', type: 'BANK', enabled: true },
  { id: 'SADAD', name_ar: 'سداد (Sadad)', type: 'WALLET', env_key: 'SADAD_API_KEY', enabled: true },
  { id: 'EDFALI', name_ar: 'ادفع لي (Edfali)', type: 'WALLET', env_key: 'EDFALI_API_KEY', enabled: true },
  { id: 'MOBICASH', name_ar: 'موبي كاش (MobiCash)', type: 'WALLET', env_key: 'MOBICASH_API_KEY', enabled: true },
  { id: 'MOAMALAT', name_ar: 'معاملات / بطاقة مصرفية (Moamalat)', type: 'CARD', env_key: 'MOAMALAT_MID', enabled: true },
];

router.get('/providers', (req, res) => {
  const providers = LIBYAN_PROVIDERS.map((p) => ({
    ...p,
    live_api_configured: p.env_key ? Boolean(process.env[p.env_key]) : true,
  }));
  res.json({ providers, currency: 'LYD' });
});

// Initiate a payment session (OnePay, QR, Bank Transfer, Sadad, Edfali, MobiCash, Moamalat)
router.post('/initiate', authenticate, (req, res) => {
  const { order_id, provider = 'ONEPAY', amount_lyd, reference = '' } = req.body;
  const order = order_id ? db.data.orders.find((o) => o.id === order_id) : null;
  const amount = round2(Number(amount_lyd ?? order?.total_lyd ?? 0));

  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'المبلغ غير صالح' });
  }

  const chosen = LIBYAN_PROVIDERS.find((p) => p.id === provider) || LIBYAN_PROVIDERS[0];
  const txId = genId('tx');
  const qrPayload =
    chosen.id === 'QR_PAY'
      ? `SHAHEEN|PAY|${txId}|${amount.toFixed(2)}|LYD|${order?.order_number || 'DIRECT'}`
      : null;

  if (!Array.isArray(db.data.payment_transactions)) db.data.payment_transactions = [];
  const tx = {
    id: txId,
    order_id: order?.id || null,
    user_id: req.user.sub,
    provider: chosen.id,
    provider_name_ar: chosen.name_ar,
    amount_lyd: amount,
    currency: 'LYD',
    reference: reference || `SHN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    qr_payload: qrPayload,
    mode: chosen.env_key && process.env[chosen.env_key] ? 'LIVE' : 'MANUAL_CONFIRM',
    status: chosen.id === 'COD' ? 'PENDING_COD' : 'PENDING_VERIFICATION',
    created_at: new Date().toISOString(),
  };

  db.data.payment_transactions.push(tx);
  db.commit();

  res.status(201).json({
    transaction: tx,
    instructions_ar:
      tx.mode === 'LIVE'
        ? `تم إنشاء جلسة دفع عبر ${chosen.name_ar}.`
        : `أضف مفتاح ${chosen.env_key || 'المصرف'} في Render لتفعيل الربط التلقائي، أو أكد المرجع ${tx.reference} يدوياً من لوحة المالك.`,
  });
});

// Verify / Confirm a payment (manual admin confirm or gateway callback)
router.post('/webhook/:provider', (req, res) => {
  const { tx_id, reference, status = 'PAID' } = req.body;
  if (!Array.isArray(db.data.payment_transactions)) db.data.payment_transactions = [];
  const tx = db.data.payment_transactions.find(
    (t) => (tx_id && t.id === tx_id) || (reference && t.reference === reference)
  );
  if (!tx) return res.status(404).json({ error: 'المعاملة غير موجودة' });

  tx.status = status;
  tx.verified_at = new Date().toISOString();

  if (status === 'PAID' && tx.order_id) {
    const order = db.data.orders.find((o) => o.id === tx.order_id);
    if (order) {
      order.payment_status = 'PAID';
      order.payment_reference = tx.reference;
    }
  }
  db.commit();
  res.json({ ok: true, transaction: tx });
});

// In-App User Wallet (Customer / Courier)
router.get('/wallet', authenticate, (req, res) => {
  if (!Array.isArray(db.data.wallet_transactions)) db.data.wallet_transactions = [];
  const user = db.data.users.find((u) => u.id === req.user.sub);
  const txs = db.data.wallet_transactions
    .filter((t) => t.user_id === req.user.sub)
    .slice(-20)
    .reverse();

  res.json({
    balance_lyd: round2(Number(user?.wallet_balance_lyd || 0)),
    currency: 'LYD',
    transactions: txs,
  });
});

router.post('/wallet/topup', authenticate, (req, res) => {
  const { amount_lyd, method = 'ONEPAY', reference = '' } = req.body;
  const amount = round2(Number(amount_lyd || 0));
  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'أدخل مبلغ شحن صحيح (أكبر من 0)' });
  }
  const user = db.data.users.find((u) => u.id === req.user.sub);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });

  if (!Array.isArray(db.data.wallet_transactions)) db.data.wallet_transactions = [];
  const tx = {
    id: genId('wtx'),
    user_id: user.id,
    type: 'TOPUP',
    method,
    amount_lyd: amount,
    reference: reference || `TOP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    status: 'PENDING_CONFIRM',
    description_ar: `طلب شحن رصيد عبر ${method}`,
    created_at: new Date().toISOString(),
  };
  db.data.wallet_transactions.push(tx);
  db.commit();

  res.status(201).json({
    ok: true,
    transaction: tx,
    balance_lyd: round2(Number(user.wallet_balance_lyd || 0)),
    message: `تم تسجيل طلب شحن ${amount.toFixed(2)} د.ل بمرجع ${tx.reference} — يُضاف لرصيدك فور تأكيد الإدارة.`,
  });
});

module.exports = router;

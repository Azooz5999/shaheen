const express = require('express');
const { db, genId } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/zones', (req, res) => {
  res.json({ zones: db.data.zones.filter((z) => z.is_active) });
});

router.get('/merchants', (req, res) => {
  const { zone_id, category, q } = req.query;
  let merchants = db.data.merchants.filter((m) => m.is_approved);
  if (zone_id) merchants = merchants.filter((m) => m.zone_id === zone_id);
  if (category) merchants = merchants.filter((m) => m.category === category);
  if (q) {
    const query = String(q).toLowerCase();
    merchants = merchants.filter(
      (m) =>
        m.name_ar.toLowerCase().includes(query) ||
        m.items.some((i) => i.name_ar.toLowerCase().includes(query))
    );
  }
  res.json({ merchants });
});

router.get('/merchants/:id', (req, res) => {
  const merchant = db.data.merchants.find((m) => m.id === req.params.id);
  if (!merchant) return res.status(404).json({ error: 'المتجر غير موجود' });
  res.json({ merchant });
});

// Merchant Portal: Add or update menu item
router.post('/merchants/:id/items', authenticate, requireRole('MERCHANT', 'ADMIN'), (req, res) => {
  const merchant = db.data.merchants.find((m) => m.id === req.params.id);
  if (!merchant) return res.status(404).json({ error: 'المتجر غير موجود' });

  const { name_ar, price_lyd, stock_qty = 50, category = 'عام', is_available = true } = req.body;
  if (!name_ar || price_lyd == null) {
    return res.status(400).json({ error: 'اسم الصنف والسعر مطلوبان' });
  }

  const item = {
    id: genId('itm'),
    name_ar,
    price_lyd: Number(price_lyd),
    stock_qty: Number(stock_qty),
    category,
    is_available: Boolean(is_available),
  };
  merchant.items.push(item);
  db.commit();
  return res.status(201).json({ item });
});

router.patch('/merchants/:id/status', authenticate, requireRole('MERCHANT', 'ADMIN'), (req, res) => {
  const merchant = db.data.merchants.find((m) => m.id === req.params.id);
  if (!merchant) return res.status(404).json({ error: 'المتجر غير موجود' });
  if (typeof req.body.is_open === 'boolean') merchant.is_open = req.body.is_open;
  if (req.body.avg_prep_minutes != null) merchant.avg_prep_minutes = Number(req.body.avg_prep_minutes);
  db.commit();
  return res.json({ merchant });
});

module.exports = router;

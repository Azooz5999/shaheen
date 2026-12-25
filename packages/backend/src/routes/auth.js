const express = require('express');
const bcrypt = require('bcryptjs');
const { db, genId } = require('../config/db');
const { signToken, authenticate } = require('../middleware/auth');

const router = express.Router();

function sanitizeUser(u) {
  const { password_hash, ...safe } = u;
  return safe;
}

router.post('/register', (req, res) => {
  const {
    full_name,
    phone,
    email,
    password,
    role = 'CUSTOMER',
    vehicle = 'MOTORCYCLE',
    plate_number = '',
    vehicle_photo = null,
    passport_photo = null,
    zone_id,
  } = req.body;

  if (!full_name || !phone || !password) {
    return res.status(400).json({ error: 'الاسم الكامل ورقم الهاتف وكلمة المرور مطلوبة' });
  }

  const allowedSelfRegister = ['CUSTOMER', 'COURIER', 'MERCHANT'];
  const finalRole = allowedSelfRegister.includes(role) ? role : 'CUSTOMER';

  // Drivers (car/motorcycle) must submit vehicle & passport photo for owner verification
  if (finalRole === 'COURIER' && (!vehicle_photo || !passport_photo)) {
    return res.status(400).json({
      error: 'أصحاب السيارات والموتو لازم يرفعوا صورة المركبة وصورة الجواز للتوثيق',
    });
  }

  if (db.data.users.some((u) => u.phone === phone)) {
    return res.status(409).json({ error: 'رقم الهاتف مسجل مسبقاً' });
  }

  const user = {
    id: genId('usr'),
    role: finalRole,
    full_name,
    phone,
    email: email || null,
    password_hash: bcrypt.hashSync(password, 8),
    is_verified: finalRole !== 'COURIER',
    is_active: true,
    created_at: new Date().toISOString(),
  };
  db.data.users.push(user);

  let courier = null;
  if (finalRole === 'COURIER') {
    const zone = db.data.zones.find((z) => z.id === zone_id) || db.data.zones[0];
    courier = {
      id: genId('cur'),
      user_id: user.id,
      name: full_name,
      phone,
      zone_id: zone.id,
      vehicle,
      plate_number,
      vehicle_photo_meta: typeof vehicle_photo === 'string' ? vehicle_photo.slice(0, 120) : null,
      passport_photo_meta: typeof passport_photo === 'string' ? passport_photo.slice(0, 120) : null,
      has_vehicle_photo: Boolean(vehicle_photo),
      has_passport_photo: Boolean(passport_photo),
      is_online: false,
      is_approved: false, // Pending admin approval after checking passport & vehicle photo
      verification_status: 'PENDING_REVIEW',
      current_lat: zone.center_lat,
      current_lng: zone.center_lng,
      wallet_balance_lyd: 0,
      total_deliveries: 0,
      rating_avg: 5.0,
      last_ping_at: new Date().toISOString(),
    };
    db.data.couriers.push(courier);
  }

  // Auto-generate OTP code for customer phone confirmation
  const otpCode = String(Math.floor(100000 + Math.random() * 900000));
  db.data.otp_codes.push({
    id: genId('otp'),
    phone,
    code: otpCode,
    expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    consumed: false,
  });

  db.commit();
  return res.status(201).json({
    token: signToken(user),
    user: sanitizeUser(user),
    courier,
    dev_otp: process.env.NODE_ENV === 'production' ? undefined : otpCode,
    message:
      finalRole === 'COURIER'
        ? 'تم إرسال طلب تسجيل المندوب بنجاح! بانتظار موافقة الإدارة بعد مراجعة صورة المركبة والجواز.'
        : 'تم إنشاء حسابك بنجاح! تم إرسال رمز التحقق.',
  });
});

router.post('/login', (req, res) => {
  const { phone, email, password } = req.body;
  const user = db.data.users.find(
    (u) => (phone && u.phone === phone) || (email && u.email === email)
  );
  if (!user || !bcrypt.compareSync(password || '', user.password_hash || '')) {
    return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'الحساب موقوف من الإدارة' });
  }
  return res.json({ token: signToken(user), user: sanitizeUser(user) });
});

router.post('/otp/send', (req, res) => {
  const { phone } = req.body;
  if (!phone) return res.status(400).json({ error: 'رقم الهاتف مطلوب' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.data.otp_codes.push({
    id: genId('otp'),
    phone,
    code,
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    consumed: false,
  });
  db.commit();
  return res.json({
    sent: true,
    phone,
    dev_otp: process.env.NODE_ENV === 'production' ? undefined : code,
  });
});

router.post('/otp/verify', (req, res) => {
  const { phone, code } = req.body;
  const entry = db.data.otp_codes.find(
    (o) => o.phone === phone && o.code === String(code) && !o.consumed && new Date(o.expires_at) > new Date()
  );
  if (!entry) {
    return res.status(400).json({ error: 'رمز التحقق غير صحيح أو منتهي الصلاحية' });
  }
  entry.consumed = true;
  let user = db.data.users.find((u) => u.phone === phone);
  if (!user) {
    user = {
      id: genId('usr'),
      role: 'CUSTOMER',
      full_name: `عميل شاهين (${phone.slice(-4)})`,
      phone,
      email: null,
      password_hash: null,
      is_verified: true,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    db.data.users.push(user);
  } else {
    user.is_verified = true;
  }
  db.commit();
  return res.json({ token: signToken(user), user: sanitizeUser(user) });
});

router.get('/me', authenticate, (req, res) => {
  const user = db.data.users.find((u) => u.id === req.user.sub);
  if (!user) return res.status(404).json({ error: 'المستخدم غير موجود' });
  const courier = db.data.couriers.find((c) => c.user_id === user.id) || null;
  return res.json({ user: sanitizeUser(user), courier });
});

module.exports = router;

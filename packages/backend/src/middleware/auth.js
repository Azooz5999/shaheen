const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'shaheen_dev_secret_change_in_prod';

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      phone: user.phone,
      name: user.full_name,
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'مطلوب تسجيل الدخول (Missing Bearer token)' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة (Invalid token)' });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'غير مصرح (Unauthenticated)' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `ليس لديك صلاحية تنفيذ هذا الإجراء. الصلاحيات المطلوبة: ${allowedRoles.join(', ')}`,
      });
    }
    return next();
  };
}

module.exports = { signToken, authenticate, requireRole, JWT_SECRET };

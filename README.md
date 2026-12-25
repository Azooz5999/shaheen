# شاهين (Shaheen) — منصة التوصيل الذكية في ليبيا

منصة توصيل متكاملة (End-to-End) مصممة على غرار منصات التوصيل الأوروبية (Wolt / Lieferando / Deliveroo / Uber Eats) بواجهة عربية **RTL** كاملة، وتسعير ديناميكي حسب المسافة والمنطقة، وتحكم كامل للمالك (**Super Admin**).

## هيكلة المشروع (Monorepo)

```text
shaheen/
├── package.json
├── docker-compose.yml              # PostgreSQL + Redis + Backend
├── .env.example
├── packages/
│   └── backend/
│       ├── db/schema.sql           # مخطط PostgreSQL الإنتاجي الكامل
│       └── src/
│           ├── config/db.js        # مخزن محلي ببيانات تجريبية ليبية للتشغيل الفوري
│           ├── middleware/auth.js  # JWT + RBAC (ADMIN, MERCHANT, COURIER, CUSTOMER)
│           ├── services/
│           │   ├── pricing.js      # Haversine + ETA + المركبة + الذروة + مناطق ليبيا + إكرامية 100%
│           │   ├── dispatch.js     # إسناد الطلبات لأقرب المناديب لحظياً عبر Socket.IO
│           │   ├── payments.js     # تسجيل القيود المالية الكاملة (Ledger)
│           │   └── integrations.js # Maps / Push Notifications / Webhooks (wakeel-saas)
│           └── routes/
│               ├── auth.js         # Register / Login / OTP / Me
│               ├── catalog.js      # Zones / Merchants / Menu Items
│               ├── orders.js       # Quote / Create / Status / Rate
│               ├── courier.js      # Online / Location / Offers / Wallet
│               └── admin.js        # Overview / Settings / Zones / Promos / Payouts / Webhooks
└── apps/
    └── web/                        # واجهة موحدة عربية RTL (عميل، مندوب، متجر، إدارة)
        ├── index.html
        ├── styles.css
        └── app.js
```

## التشغيل المحلي الفوري

```bash
cd shaheen
npm run install:backend
npm start
```

ثم افتح: `http://localhost:4000`

## الحسابات التجريبية (Demo Accounts)

| الدور | البريد الإلكتروني | كلمة المرور |
|---|---|---|
| **المالك (Super Admin)** | `owner@shaheen.ly` | `Shaheen@2026` |
| **المتجر (Merchant)** | `jabal@shaheen.ly` | `123456` |
| **المندوب (Courier)** | `ahmed.rider@shaheen.ly` | `123456` |
| **العميل (Customer)** | `salem@shaheen.ly` | `123456` |

## التشغيل الإنتاجي بـ Docker

```bash
cp .env.example .env
docker compose up -d --build
```

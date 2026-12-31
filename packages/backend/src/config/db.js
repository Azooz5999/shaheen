const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const DATA_FILE = path.join(__dirname, '..', '..', 'data', 'shaheen-store.json');

function genId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function createSeedData() {
  const adminPasswordHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Shaheen@2026', 8);
  const demoPasswordHash = bcrypt.hashSync('123456', 8);

  const zones = [
    {
      id: 'zone_tripoli',
      city_name_ar: 'طرابلس',
      city_name_en: 'Tripoli',
      zone_code: 'TIP-01',
      center_lat: 32.8872,
      center_lng: 13.1913,
      radius_km: 25,
      base_fare_lyd: 5,
      per_km_rate_lyd: 1.75,
      per_min_rate_lyd: 0.2,
      min_fare_lyd: 6,
      surge_multiplier: 1.0,
      is_active: true,
    },
    {
      id: 'zone_mizdah',
      city_name_ar: 'مزدة',
      city_name_en: 'Mizdah',
      zone_code: 'MZD-01',
      center_lat: 31.4494,
      center_lng: 12.9853,
      radius_km: 15,
      base_fare_lyd: 4,
      per_km_rate_lyd: 1.5,
      per_min_rate_lyd: 0.15,
      min_fare_lyd: 5,
      surge_multiplier: 1.0,
      is_active: true,
    },
    {
      id: 'zone_benghazi',
      city_name_ar: 'بنغازي',
      city_name_en: 'Benghazi',
      zone_code: 'BEN-01',
      center_lat: 32.1194,
      center_lng: 20.0868,
      radius_km: 25,
      base_fare_lyd: 5,
      per_km_rate_lyd: 1.75,
      per_min_rate_lyd: 0.2,
      min_fare_lyd: 6,
      surge_multiplier: 1.0,
      is_active: true,
    },
    {
      id: 'zone_misrata',
      city_name_ar: 'مصراتة',
      city_name_en: 'Misrata',
      zone_code: 'MRA-01',
      center_lat: 32.3754,
      center_lng: 15.0925,
      radius_km: 20,
      base_fare_lyd: 4.5,
      per_km_rate_lyd: 1.6,
      per_min_rate_lyd: 0.18,
      min_fare_lyd: 5.5,
      surge_multiplier: 1.0,
      is_active: true,
    },
  ];

  const users = [
    {
      id: 'usr_admin',
      role: 'ADMIN',
      full_name: 'عزو — مالك منصة شاهين',
      phone: process.env.ADMIN_PHONE || '+218910000000',
      email: process.env.ADMIN_EMAIL || 'owner@shaheen.ly',
      password_hash: adminPasswordHash,
      is_verified: true,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr_merchant_1',
      role: 'MERCHANT',
      full_name: 'مطعم ومشويات الجبل',
      phone: '+218911111111',
      email: 'jabal@shaheen.ly',
      password_hash: demoPasswordHash,
      is_verified: true,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr_courier_1',
      role: 'COURIER',
      full_name: 'أحمد الليبي (مندوب)',
      phone: '+218922222222',
      email: 'ahmed.rider@shaheen.ly',
      password_hash: demoPasswordHash,
      is_verified: true,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: 'usr_customer_1',
      role: 'CUSTOMER',
      full_name: 'سالم محمد',
      phone: '+218944444444',
      email: 'salem@shaheen.ly',
      password_hash: demoPasswordHash,
      is_verified: true,
      is_active: true,
      created_at: new Date().toISOString(),
    },
  ];

  const couriers = [
    {
      id: 'cur_1',
      user_id: 'usr_courier_1',
      name: 'أحمد الليبي',
      zone_id: 'zone_mizdah',
      vehicle: 'MOTORCYCLE',
      plate_number: '5-48210',
      is_online: true,
      is_approved: true,
      current_lat: 31.4512,
      current_lng: 12.9871,
      wallet_balance_lyd: 145.5,
      total_deliveries: 28,
      rating_avg: 4.9,
      last_ping_at: new Date().toISOString(),
    },
  ];

  const merchants = [
    {
      id: 'mer_1',
      owner_user_id: 'usr_merchant_1',
      zone_id: 'zone_mizdah',
      name_ar: 'متجر عزو95 — إكسسوارات وصيانة',
      category: 'إلكترونيات',
      address_text: 'وسط مدينة مزدة، قرب الإشارة الضوئية',
      lat: 31.4494,
      lng: 12.9853,
      commission_pct: 10,
      avg_prep_minutes: 15,
      is_open: true,
      is_approved: true,
      rating_avg: 4.9,
      items: [
        { id: 'itm_1', name_ar: 'شاحن سريع Type-C أصلي', price_lyd: 45, stock_qty: 20, is_available: true, category: 'شواحن' },
        { id: 'itm_2', name_ar: 'سماعة بلوتوث رياضية', price_lyd: 65, stock_qty: 12, is_available: true, category: 'سماعات' },
        { id: 'itm_3', name_ar: 'واقي شاشة ضد الكسر', price_lyd: 20, stock_qty: 50, is_available: true, category: 'حماية' },
      ],
    },
    {
      id: 'mer_2',
      owner_user_id: 'usr_merchant_1',
      zone_id: 'zone_mizdah',
      name_ar: 'مطعم ومشويات الجبل',
      category: 'مطاعم',
      address_text: 'الشارع الرئيسي، مزدة',
      lat: 31.4525,
      lng: 12.9891,
      commission_pct: 15,
      avg_prep_minutes: 25,
      is_open: true,
      is_approved: true,
      rating_avg: 4.7,
      items: [
        { id: 'itm_4', name_ar: 'وجبة شاورما دجاج عربي', price_lyd: 18, stock_qty: 40, is_available: true, category: 'ساندويتشات' },
        { id: 'itm_5', name_ar: 'مشاوي مشكلة (نفر)', price_lyd: 42, stock_qty: 18, is_available: true, category: 'مشاوي' },
        { id: 'itm_6', name_ar: 'بطاطس مقلية كبيرة', price_lyd: 10, stock_qty: 60, is_available: true, category: 'مقبلات' },
      ],
    },
    {
      id: 'mer_3',
      owner_user_id: 'usr_merchant_1',
      zone_id: 'zone_tripoli',
      name_ar: 'سوبرماركت شاهين الطازج',
      category: 'بقالة',
      address_text: 'حي الأندلس، طرابلس',
      lat: 32.8752,
      lng: 13.1513,
      commission_pct: 12,
      avg_prep_minutes: 20,
      is_open: true,
      is_approved: true,
      rating_avg: 4.8,
      items: [
        { id: 'itm_7', name_ar: 'فواكه مجففة شاهين (500 جم)', price_lyd: 35, stock_qty: 30, is_available: true, category: 'شاهين' },
        { id: 'itm_8', name_ar: 'زيت زيتون جبل نفوسة (1 لتر)', price_lyd: 55, stock_qty: 15, is_available: true, category: 'مؤونة' },
      ],
    },
  ];

  const settings = {
    platform_name: 'Shaheen (شاهين)',
    currency: 'LYD',
    default_merchant_commission_pct: 15,
    category_commissions_pct: {
      'مطاعم': 15,
      'بقالة': 10,
      'إلكترونيات': 7,
      'محلات': 10,
    },
    taxi_commission_pct: 12,
    default_delivery_platform_cut_pct: 20,
    transparent_service_fee_lyd: 1.0,
    tip_to_rider_pct: 100,
    merchant_featured_slot_lyd: 50,
    driver_subscription_plans: [
      { id: 'plan_weekly', name_ar: 'شاهين برو — أسبوعي', price_lyd: 25, days: 7, commission_pct: 0 },
      { id: 'plan_monthly', name_ar: 'شاهين برو — شهري', price_lyd: 80, days: 30, commission_pct: 0 },
    ],
    peak_hours: [
      { start: '12:00', end: '15:00', multiplier: 1.2 },
      { start: '19:00', end: '23:00', multiplier: 1.3 },
    ],
    cod_enabled: true,
    bank_transfer_enabled: true,
    local_wallet_enabled: true,
    updated_at: new Date().toISOString(),
  };

  const promos = [
    {
      id: 'prm_1',
      code: 'SHAHEEN10',
      discount_type: 'PERCENT',
      discount_value: 10,
      min_order_lyd: 20,
      max_uses: 500,
      used_count: 14,
      is_active: true,
    },
  ];

  return {
    users,
    otp_codes: [],
    zones,
    couriers,
    merchants,
    orders: [],
    dispatch_offers: [],
    ratings: [],
    ledger_entries: [],
    payouts: [],
    promos,
    webhooks: [],
    settings,
  };
}

class Store {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(DATA_FILE)) {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      }
    } catch (_) {}
    const seed = createSeedData();
    this._save(seed);
    return seed;
  }

  _save(data = this.data) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  }

  commit() {
    this._save(this.data);
  }
}

const db = new Store();

module.exports = { db, genId };

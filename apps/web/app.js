const API_BASE = '/api';

const state = {
  zones: [],
  merchants: [],
  cart: [],
  selectedMerchantId: null,
  selectedCategory: '',
  dropoffLat: null,
  dropoffLng: null,
  map: null,
  dropoffMarker: null,
  merchantMarkers: [],
  currentUser: null,
  tokensByRole: {},
};

const ROLE_LABELS = {
  CUSTOMER: 'عميل',
  COURIER: 'سائق / مندوب',
  MERCHANT: 'صاحب متجر',
  ADMIN: 'المالك (Super Admin)',
};

function saveSession(user, token) {
  state.currentUser = user;
  if (user && token) {
    state.tokensByRole[user.role] = token;
  }
  try {
    localStorage.setItem('shaheen_session', JSON.stringify({ user, token }));
  } catch (_) {}
  renderAuthState();
}

function loadSession() {
  try {
    const raw = localStorage.getItem('shaheen_session');
    if (!raw) return;
    const { user, token } = JSON.parse(raw);
    if (user && token) {
      state.currentUser = user;
      state.tokensByRole[user.role] = token;
    }
  } catch (_) {}
}

function clearSession() {
  state.currentUser = null;
  state.tokensByRole = {};
  try { localStorage.removeItem('shaheen_session'); } catch (_) {}
  renderAuthState();
}

function renderAuthState() {
  const profileCard = document.getElementById('loggedInProfile');
  const guestHeader = document.getElementById('authGuestHeader');
  const custPanel = document.getElementById('customer-auth');
  const drvPanel = document.getElementById('driver-auth');
  if (!profileCard || !guestHeader) return;

  if (state.currentUser) {
    profileCard.style.display = 'block';
    guestHeader.style.display = 'none';
    custPanel.classList.remove('active');
    drvPanel.classList.remove('active');
    const name = state.currentUser.full_name || 'مستخدم شاهين';
    document.getElementById('profileAvatar').textContent = name.trim().charAt(0) || 'ش';
    document.getElementById('profileName').textContent = name;
    document.getElementById('profilePhone').textContent = state.currentUser.phone || state.currentUser.email || '';
    document.getElementById('profileRoleBadge').textContent = ROLE_LABELS[state.currentUser.role] || state.currentUser.role;
    loadWallet();
  } else {
    profileCard.style.display = 'none';
    guestHeader.style.display = 'block';
    custPanel.classList.add('active');
    drvPanel.classList.remove('active');
  }
}

async function loadWallet() {
  const balEl = document.getElementById('userWalletBalance');
  const listEl = document.getElementById('walletTxList');
  if (!balEl || !state.currentUser) return;
  try {
    const data = await api('/payments/wallet', {}, state.currentUser.role);
    balEl.textContent = `${Number(data.balance_lyd || 0).toFixed(2)} د.ل`;
    if (listEl) {
      listEl.innerHTML = data.transactions.length
        ? data.transactions
            .map(
              (t) => `
          <div class="item-row">
            <div>
              <div>${t.description_ar || t.method}</div>
              <div class="muted small">مرجع: ${t.reference} • ${t.status === 'PENDING_CONFIRM' ? 'قيد التأكيد' : 'مؤكد ✓'}</div>
            </div>
            <strong>+${Number(t.amount_lyd).toFixed(2)} د.ل</strong>
          </div>`
            )
            .join('')
        : '<div class="muted small">لا توجد عمليات شحن بعد.</div>';
    }
  } catch (_) {}
}

async function api(path, options = {}, role = 'CUSTOMER') {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = state.tokensByRole[role] || (state.currentUser && state.tokensByRole[state.currentUser.role]);
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function ensureDemoToken(role) {
  if (role === 'ADMIN') return state.tokensByRole.ADMIN || null;
  if (state.tokensByRole[role]) return state.tokensByRole[role];
  const creds = {
    MERCHANT: { email: 'jabal@shaheen.ly', password: '123456' },
    COURIER: { email: 'ahmed.rider@shaheen.ly', password: '123456' },
    CUSTOMER: { email: 'salem@shaheen.ly', password: '123456' },
  }[role];
  if (!creds) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(creds),
    });
    const data = await res.json();
    if (res.ok && data.token) {
      state.tokensByRole[role] = data.token;
      return data.token;
    }
  } catch (_) {}
  return null;
}

function initMap() {
  if (typeof L === 'undefined' || state.map) return;
  state.map = L.map('deliveryMap').setView([31.4494, 12.9853], 14);

  const streetLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    maxZoom: 19,
  });

  // Realistic high-resolution satellite imagery (Esri, free, no API key)
  const satelliteLayer = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: '© Esri Satellite',
      maxZoom: 19,
    }
  );

  let isSatellite = true;
  satelliteLayer.addTo(state.map);

  const toggleBtn = document.getElementById('toggleMapLayerBtn');
  if (toggleBtn) {
    toggleBtn.textContent = '🗺️ شوارع';
    toggleBtn.addEventListener('click', () => {
      if (isSatellite) {
        state.map.removeLayer(satelliteLayer);
        streetLayer.addTo(state.map);
        toggleBtn.textContent = '🛰️ قمر صناعي';
      } else {
        state.map.removeLayer(streetLayer);
        satelliteLayer.addTo(state.map);
        toggleBtn.textContent = '🗺️ شوارع';
      }
      isSatellite = !isSatellite;
    });
  }

  state.map.on('click', async (e) => {
    state.dropoffLat = e.latlng.lat;
    state.dropoffLng = e.latlng.lng;
    if (state.dropoffMarker) state.dropoffMarker.setLatLng(e.latlng);
    else {
      state.dropoffMarker = L.marker(e.latlng)
        .addTo(state.map)
        .bindPopup('موقع التوصيل')
        .openPopup();
    }
    document.getElementById('addressInput').value = `موقع محدد على الخريطة (${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)})`;
    await refreshQuote();
  });
}

function plotMerchantsOnMap(merchants) {
  if (!state.map || typeof L === 'undefined') return;
  state.merchantMarkers.forEach((m) => state.map.removeLayer(m));
  state.merchantMarkers = merchants.map((m) =>
    L.circleMarker([m.lat, m.lng], {
      radius: 8,
      color: '#00d2ff',
      fillColor: '#0066ff',
      fillOpacity: 0.9,
      weight: 2,
    })
      .addTo(state.map)
      .bindPopup(`<b>${m.name_ar}</b><br/>${m.avg_prep_minutes} دقيقة`)
  );
  if (merchants[0]) state.map.setView([merchants[0].lat, merchants[0].lng], 13);
}

function switchView(view) {
  document.querySelectorAll('#roleTabs .tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.add('active');
  if (view === 'customer' && state.map) setTimeout(() => state.map.invalidateSize(), 150);
  if (view === 'courier') loadCourierView();
  if (view === 'merchant') loadMerchantView();
  if (view === 'admin') loadAdminView();
}

function setupTabs() {
  document.querySelectorAll('#roleTabs .tab').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('openAuthBtn').addEventListener('click', () => switchView('auth'));

  document.querySelectorAll('#authRoleSwitch .switch-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#authRoleSwitch .switch-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.auth-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.authPanel).classList.add('active');
    });
  });

  document.querySelectorAll('#catPills .cat-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#catPills .cat-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.selectedCategory = pill.dataset.cat;
      renderMerchants();
    });
  });
}

function bindImagePreview(inputId, imgId) {
  document.getElementById(inputId).addEventListener('change', (e) => {
    const file = e.target.files[0];
    const img = document.getElementById(imgId);
    if (!file) { img.style.display = 'none'; return; }
    const reader = new FileReader();
    reader.onload = () => { img.src = reader.result; img.style.display = 'block'; };
    reader.readAsDataURL(file);
  });
}

function setupAuthForms() {
  const custMsg = document.getElementById('custAuthMsg');
  const drvMsg = document.getElementById('drvAuthMsg');

  bindImagePreview('drvVehiclePhoto', 'drvVehiclePreview');
  bindImagePreview('drvPassportPhoto', 'drvPassportPreview');

  document.getElementById('custRegisterBtn').addEventListener('click', async () => {
    try {
      const data = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role: 'CUSTOMER',
          full_name: document.getElementById('custName').value.trim(),
          phone: document.getElementById('custPhone').value.trim(),
          password: document.getElementById('custPass').value,
        }),
      });
      saveSession(data.user, data.token);
      custMsg.textContent = 'تم إنشاء حسابك بنجاح! تقدر تطلب الآن مباشرة.';
    } catch (err) { custMsg.textContent = err.message; }
  });

  document.getElementById('custLoginBtn').addEventListener('click', async () => {
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          phone: document.getElementById('custPhone').value.trim(),
          password: document.getElementById('custPass').value,
        }),
      });
      saveSession(data.user, data.token);
      custMsg.textContent = `أهلاً ${data.user.full_name}! تم تسجيل دخولك بنجاح.`;
    } catch (err) { custMsg.textContent = err.message; }
  });

  const userLogoutBtn = document.getElementById('userLogoutBtn');
  if (userLogoutBtn) {
    userLogoutBtn.addEventListener('click', () => clearSession());
  }

  const topupBtn = document.getElementById('topupSubmitBtn');
  if (topupBtn) {
    topupBtn.addEventListener('click', async () => {
      const msg = document.getElementById('topupMsg');
      try {
        const amount_lyd = Number(document.getElementById('topupAmount').value || 0);
        const method = document.getElementById('topupMethod').value;
        const reference = document.getElementById('topupRef').value.trim();
        const data = await api('/payments/wallet/topup', {
          method: 'POST',
          body: JSON.stringify({ amount_lyd, method, reference }),
        });
        msg.textContent = data.message;
        document.getElementById('topupAmount').value = '';
        document.getElementById('topupRef').value = '';
        await loadWallet();
      } catch (err) { msg.textContent = err.message; }
    });
  }

  const ownerLoginBtn = document.getElementById('ownerLoginBtn');
  if (ownerLoginBtn) {
    ownerLoginBtn.addEventListener('click', async () => {
      const ownerMsg = document.getElementById('ownerLoginMsg');
      try {
        const res = await fetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('ownerEmail').value.trim(),
            password: document.getElementById('ownerPassword').value,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'بيانات الدخول غير صحيحة');
        if (data.user.role !== 'ADMIN') throw new Error('هذا الحساب ليس حساب مالك');
        state.tokensByRole.ADMIN = data.token;
        ownerMsg.textContent = '';
        document.getElementById('ownerPassword').value = '';
        switchView('admin');
      } catch (err) { ownerMsg.textContent = err.message; }
    });
  }

  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
  if (adminLogoutBtn) {
    adminLogoutBtn.addEventListener('click', () => {
      delete state.tokensByRole.ADMIN;
      switchView('customer');
    });
  }

  document.getElementById('drvRegisterBtn').addEventListener('click', async () => {
    try {
      const vFile = document.getElementById('drvVehiclePhoto').files[0];
      const pFile = document.getElementById('drvPassportPhoto').files[0];
      if (!vFile || !pFile) {
        drvMsg.textContent = 'لازم ترفع صورة المركبة وصورة الجواز أولاً!';
        return;
      }
      const data = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          role: 'COURIER',
          full_name: document.getElementById('drvName').value.trim(),
          phone: document.getElementById('drvPhone').value.trim(),
          password: document.getElementById('drvPass').value,
          vehicle: document.getElementById('drvVehicle').value,
          plate_number: document.getElementById('drvPlate').value.trim(),
          vehicle_photo: vFile.name,
          passport_photo: pFile.name,
        }),
      });
      state.tokensByRole.COURIER = data.token;
      drvMsg.textContent = data.message;
    } catch (err) { drvMsg.textContent = err.message; }
  });
}

async function loadCatalog() {
  const [{ zones }, { merchants }] = await Promise.all([
    api('/catalog/zones'),
    api('/catalog/merchants'),
  ]);
  state.zones = zones;
  state.merchants = merchants;

  document.getElementById('zoneFilter').innerHTML =
    `<option value="">كل المدن</option>` +
    zones.map((z) => `<option value="${z.id}">${z.city_name_ar}</option>`).join('');

  renderMerchants();
}

function renderMerchants() {
  const zoneId = document.getElementById('zoneFilter').value;
  const q = document.getElementById('searchInput').value.trim().toLowerCase();

  const filtered = state.merchants.filter((m) => {
    if (zoneId && m.zone_id !== zoneId) return false;
    if (state.selectedCategory && m.category !== state.selectedCategory) return false;
    if (q && !m.name_ar.toLowerCase().includes(q) && !m.items.some((i) => i.name_ar.toLowerCase().includes(q))) {
      return false;
    }
    return true;
  });

  document.getElementById('storeCount').textContent = `${filtered.length} متجر`;
  plotMerchantsOnMap(filtered);

  document.getElementById('merchantsList').innerHTML = filtered
    .map(
      (m) => `
      <div class="card">
        <div class="row space-between">
          <h3>${m.name_ar}</h3>
          <span class="pill">★ ${m.rating_avg}</span>
        </div>
        <p class="muted">${m.category} • ⏱ ${m.avg_prep_minutes} د • ${m.address_text}</p>
        <div>
          ${m.items
            .map(
              (item) => `
            <div class="item-row">
              <div>
                <div>${item.name_ar}</div>
                <div class="muted">${item.price_lyd} د.ل</div>
              </div>
              <button class="btn primary" onclick="addToCart('${m.id}','${item.id}')">+ إضافة</button>
            </div>`
            )
            .join('')}
        </div>
      </div>`
    )
    .join('');
}

window.addToCart = async (merchantId, itemId) => {
  if (state.selectedMerchantId && state.selectedMerchantId !== merchantId) state.cart = [];
  state.selectedMerchantId = merchantId;
  const merchant = state.merchants.find((m) => m.id === merchantId);
  const item = merchant.items.find((i) => i.id === itemId);
  const existing = state.cart.find((c) => c.item_id === itemId);
  if (existing) existing.quantity += 1;
  else state.cart.push({ item_id: item.id, name_ar: item.name_ar, price_lyd: item.price_lyd, quantity: 1 });
  renderCart();
  await refreshQuote();
};

function renderCart() {
  const count = state.cart.reduce((s, c) => s + c.quantity, 0);
  document.getElementById('cartCountBadge').textContent = `${count} صنف`;
  const el = document.getElementById('cartItems');
  if (!state.cart.length) {
    el.innerHTML = 'السلة فارغة — أضف أصنافاً من المتاجر.';
    return;
  }
  el.innerHTML = state.cart
    .map(
      (c) => `
      <div class="item-row">
        <div>${c.name_ar} × ${c.quantity}</div>
        <div>${(c.price_lyd * c.quantity).toFixed(2)} د.ل</div>
      </div>`
    )
    .join('');
}

async function refreshQuote() {
  const box = document.getElementById('quoteBox');
  if (!state.cart.length || !state.selectedMerchantId) {
    box.innerHTML = '<span class="muted">أضف أصنافاً لعرض سعر التوصيل الديناميكي</span>';
    return;
  }
  const subtotal = state.cart.reduce((s, i) => s + i.price_lyd * i.quantity, 0);
  const { quote } = await api('/orders/quote', {
    method: 'POST',
    body: JSON.stringify({
      merchant_id: state.selectedMerchantId,
      dropoff_lat: state.dropoffLat,
      dropoff_lng: state.dropoffLng,
      vehicle_type: document.getElementById('vehicleSelect').value,
      tip_lyd: Number(document.getElementById('tipInput').value || 0),
      promo_code: document.getElementById('promoInput').value.trim(),
      subtotal_lyd: subtotal,
    }),
  });

  box.innerHTML = `
    <div class="quote-line"><span>المسافة</span><span>${quote.distance_km} كم</span></div>
    <div class="quote-line"><span>الوقت المتوقع</span><span>${quote.eta_minutes} د</span></div>
    <div class="quote-line"><span>مضاعف الذروة</span><span>×${quote.surge_multiplier}</span></div>
    <div class="quote-line"><span>قيمة الطلب</span><span>${quote.subtotal_lyd.toFixed(2)} د.ل</span></div>
    <div class="quote-line"><span>التوصيل</span><span>${quote.delivery_fee_lyd.toFixed(2)} د.ل</span></div>
    <div class="quote-line"><span>إكرامية المندوب</span><span>${quote.tip_lyd.toFixed(2)} د.ل</span></div>
    <div class="quote-line quote-total"><span>الإجمالي</span><span>${quote.total_lyd.toFixed(2)} د.ل</span></div>
  `;
}

async function placeOrder() {
  if (!state.cart.length) return alert('السلة فارغة!');
  await ensureDemoToken('CUSTOMER');
  const statusEl = document.getElementById('customerOrderStatus');
  try {
    const { order } = await api(
      '/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          merchant_id: state.selectedMerchantId,
          items: state.cart,
          dropoff_lat: state.dropoffLat,
          dropoff_lng: state.dropoffLng,
          dropoff_address: document.getElementById('addressInput').value,
          vehicle_type: document.getElementById('vehicleSelect').value,
          payment_method: document.getElementById('paymentSelect').value,
          tip_lyd: Number(document.getElementById('tipInput').value || 0),
          promo_code: document.getElementById('promoInput').value.trim(),
        }),
      },
      'CUSTOMER'
    );
    state.cart = [];
    renderCart();
    await refreshQuote();
    statusEl.textContent = `تم إنشاء الطلب ${order.order_number} بنجاح! الإجمالي: ${order.total_lyd} د.ل`;
  } catch (err) { statusEl.textContent = err.message; }
}

async function loadCourierView() {
  await ensureDemoToken('COURIER');
  const { offers, courier } = await api('/courier/offers', {}, 'COURIER');
  const { orders } = await api('/orders', {}, 'COURIER');
  document.getElementById('courierBalance').textContent = `الرصيد: ${Number(courier?.wallet_balance_lyd || 0).toFixed(2)} د.ل`;

  document.getElementById('courierOffers').innerHTML = offers.length
    ? offers.map((o) => `
      <div class="mini-card">
        <div class="row space-between"><strong>${o.order_number}</strong><span class="pill">${o.offered_payout_lyd} د.ل</span></div>
        <p class="muted">${o.dropoff_address} • ${o.distance_km} كم • إكرامية: ${o.tip_lyd} د.ل</p>
        <div class="row">
          <button class="btn success" onclick="respondOffer('${o.id}','ACCEPT')">قبول</button>
          <button class="btn danger" onclick="respondOffer('${o.id}','REJECT')">رفض</button>
        </div>
      </div>`).join('')
    : '<p class="muted">لا توجد عروض حالياً.</p>';

  document.getElementById('courierOrders').innerHTML = orders.length
    ? orders.map((o) => `
      <div class="mini-card">
        <div class="row space-between"><strong>${o.order_number}</strong><span class="pill">${o.status}</span></div>
        <p class="muted">${o.dropoff_address} • صافي المندوب: ${o.courier_payout_lyd} د.ل</p>
        <div class="row">
          <button class="btn primary" onclick="updateOrderStatus('${o.id}','PICKED_UP','COURIER')">تم الاستلام</button>
          <button class="btn success" onclick="updateOrderStatus('${o.id}','DELIVERED','COURIER')">تم التوصيل</button>
        </div>
      </div>`).join('')
    : '<p class="muted">لا توجد طلبات مسندة.</p>';
}

window.respondOffer = async (offerId, action) => {
  await api(`/courier/offers/${offerId}/respond`, { method: 'POST', body: JSON.stringify({ action }) }, 'COURIER');
  await loadCourierView();
};

async function loadMerchantView() {
  await ensureDemoToken('MERCHANT');
  const { orders } = await api('/orders', {}, 'MERCHANT');
  document.getElementById('merchantOrders').innerHTML = orders.length
    ? orders.map((o) => `
      <div class="mini-card">
        <div class="row space-between"><strong>${o.order_number} — ${o.merchant_name_ar}</strong><span class="pill">${o.status}</span></div>
        <p class="muted">قيمة الأصناف: ${o.subtotal_lyd} د.ل • صافي المتجر: ${o.merchant_net_lyd} د.ل</p>
        <div class="row wrap">
          <button class="btn primary" onclick="updateOrderStatus('${o.id}','ACCEPTED_BY_MERCHANT','MERCHANT')">قبول وإرسال للمندوب</button>
          <button class="btn success" onclick="updateOrderStatus('${o.id}','READY_FOR_PICKUP','MERCHANT')">جاهز للاستلام</button>
        </div>
      </div>`).join('')
    : '<p class="muted">لا توجد طلبات واردة حالياً.</p>';
}

window.updateOrderStatus = async (orderId, status, role) => {
  await ensureDemoToken(role);
  await api(`/orders/${orderId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }, role);
  if (role === 'MERCHANT') await loadMerchantView();
  if (role === 'COURIER') await loadCourierView();
};

async function loadAdminView() {
  await ensureDemoToken('ADMIN');
  const data = await api('/admin/overview', {}, 'ADMIN');
  const s = data.stats;

  document.getElementById('adminStats').innerHTML = [
    ['إجمالي الطلبات', s.total_orders],
    ['الطلبات النشطة', s.active_orders],
    ['المبيعات (GMV)', `${s.gmv_lyd} د.ل`],
    ['أرباح المنصة', `${s.platform_revenue_lyd} د.ل`],
    ['مستحقات السائقين', `${s.courier_payouts_lyd} د.ل`],
    ['السائقون المتصلون', s.online_couriers],
  ].map(([label, value]) => `<div class="stat-card"><div class="stat-label">${label}</div><div class="stat-value">${value}</div></div>`).join('');

  document.getElementById('adminSettings').innerHTML = `
    <div class="quote-line"><span>عمولة المتاجر</span><strong>${data.settings.default_merchant_commission_pct}%</strong></div>
    <div class="quote-line"><span>نسبة المنصة من التوصيل</span><strong>${data.settings.default_delivery_platform_cut_pct}%</strong></div>
    <div class="quote-line"><span>نسبة الإكرامية للمندوب</span><strong>${data.settings.tip_to_rider_pct}%</strong></div>
    <div class="quote-line"><span>العملة</span><strong>${data.settings.currency}</strong></div>
  `;

  document.getElementById('adminLedger').innerHTML = data.recent_ledger.length
    ? data.recent_ledger.map((l) => `<div class="item-row"><div><div>${l.description || l.entry_type}</div><div class="muted">${l.entry_type}</div></div><strong>${l.amount_lyd} ${l.currency}</strong></div>`).join('')
    : '<p class="muted">لا توجد قيود مالية بعد.</p>';

  document.getElementById('adminZones').innerHTML = data.zones
    .map((z) => `<div class="mini-card"><strong>${z.city_name_ar} (${z.zone_code})</strong><p class="muted">أساسي: ${z.base_fare_lyd} د.ل • كم: ${z.per_km_rate_lyd} د.ل • الذروة: ×${z.surge_multiplier}</p></div>`).join('');
}

document.addEventListener('DOMContentLoaded', async () => {
  loadSession();
  initMap();
  setupTabs();
  setupAuthForms();
  renderAuthState();
  await loadCatalog();
  await refreshQuote();

  document.getElementById('zoneFilter').addEventListener('change', (e) => {
    const z = state.zones.find((item) => item.id === e.target.value);
    document.getElementById('activeCityLabel').textContent = z ? `ليبيا • ${z.city_name_ar}` : 'ليبيا • كل المدن';
    renderMerchants();
  });
  document.getElementById('searchInput').addEventListener('input', renderMerchants);
  ['vehicleSelect', 'tipInput', 'promoInput'].forEach((id) => {
    document.getElementById(id).addEventListener('change', refreshQuote);
    document.getElementById(id).addEventListener('input', refreshQuote);
  });
  document.getElementById('placeOrderBtn').addEventListener('click', placeOrder);
});

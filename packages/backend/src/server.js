const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const authRoutes = require('./routes/auth');
const catalogRoutes = require('./routes/catalog');
const orderRoutes = require('./routes/orders');
const courierRoutes = require('./routes/courier');
const adminRoutes = require('./routes/admin');
const paymentRoutes = require('./routes/payments');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] },
});

app.set('io', io);
app.use(cors());
app.use(express.json());

// Real-time Socket.IO channels for dispatch & live GPS tracking
io.on('connection', (socket) => {
  socket.on('join:courier', (courierId) => {
    socket.join(`courier:${courierId}`);
  });
  socket.on('join:order', (orderId) => {
    socket.join(`order:${orderId}`);
  });
});

// Health & info
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'Shaheen (شاهين) Delivery Platform API',
    version: '1.0.0',
    currency: 'LYD',
    time: new Date().toISOString(),
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/courier', courierRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/payments', paymentRoutes);

// Serve Digital Asset Links explicitly (express.static ignores dotfiles by default)
const webDir = path.join(__dirname, '..', '..', '..', 'apps', 'web');
app.get('/.well-known/assetlinks.json', (req, res) => {
  res.type('application/json').sendFile(path.join(webDir, '.well-known', 'assetlinks.json'));
});

// Serve unified Arabic RTL web app
app.use(express.static(webDir));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.sendFile(path.join(webDir, 'index.html'));
});

const PORT = Number(process.env.PORT || 4000);
server.listen(PORT, () => {
  console.log(`Shaheen (شاهين) server running on http://localhost:${PORT}`);
});

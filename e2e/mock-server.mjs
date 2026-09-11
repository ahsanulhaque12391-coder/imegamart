/**
 * Staging QA server: serves a built storefront (dist) plus a mock of the PHP API.
 *
 * The mock follows the contracts in public/api/*.php — notably orders.php, which
 * ignores client prices and recomputes subtotal, delivery and coupon discount on
 * the server. It never talks to a real database, courier, SMS or payment gateway.
 *
 *   node e2e/mock-server.mjs --dist <built dir> --port 4180 [--mode ok|down]
 *
 * --mode down reproduces the production failure (every /api/* → HTTP 500
 * "Service temporarily unavailable", as returned by config.php on DB failure).
 *
 * Test helpers (not part of the real API):
 *   GET  /__mock/orders   → orders received so far
 *   POST /__mock/reset    → clear orders
 *   POST /__mock/mode     → {"mode":"ok"|"down"}
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fx from './fixtures/data.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};

const distDir = path.resolve(arg('dist', path.join(here, '..', '.staging-build')));
const port = Number(arg('port', 4180));
let mode = arg('mode', 'ok');
const orderDelayMs = Number(arg('order-delay', 900));

const imagesDir = path.join(here, 'fixtures', 'images');
const orders = [];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : headers['Content-Type'] || 'text/plain',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function productRow(p, withDescription) {
  const { description, ...rest } = p;
  return withDescription ? { ...rest, description } : rest;
}

function deliveryFor(district, subtotal) {
  const dc = fx.settings.delivery_charges;
  if (dc.freeDeliveryMinAmount > 0 && subtotal >= dc.freeDeliveryMinAmount) return 0;
  return district === 'ঢাকা' ? dc.insideDhaka : dc.outsideDhaka;
}

function couponDiscount(code, subtotal) {
  const c = code && fx.coupons[String(code).trim().toUpperCase()];
  if (!c) return 0;
  if (c.minOrderAmount > 0 && subtotal < c.minOrderAmount) return 0;
  if (c.type === 'percentage') {
    const d = (subtotal * c.value) / 100;
    return Math.round((c.maxDiscount ? Math.min(d, c.maxDiscount) : d) * 100) / 100;
  }
  return Math.min(c.value, subtotal);
}

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/api\//, '');
  if (mode === 'down') {
    return send(res, 500, { success: false, error: 'Service temporarily unavailable' });
  }

  if (route === 'health.php') return send(res, 200, { status: 'ok', mock: true });

  if (route === 'products.php' && req.method === 'GET') {
    const slug = url.searchParams.get('slug');
    const cat = url.searchParams.get('category');
    const search = (url.searchParams.get('search') || '').toLowerCase();
    let list = [...fx.products];
    if (slug) list = list.filter((p) => p.slug === slug);
    if (cat) list = list.filter((p) => p.category_slug === cat);
    if (search) list = list.filter((p) => p.name.toLowerCase().includes(search) || p.tags.some((t) => t.includes(search)));
    list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return send(res, 200, {
      data: list.map((p) => productRow(p, Boolean(slug))),
      pagination: { page: 1, limit: 50, total: list.length, totalPages: 1 },
    });
  }

  if (route === 'categories.php' && req.method === 'GET') {
    const data = fx.categories.map((c) => ({
      ...c,
      product_count: fx.products.filter((p) => p.category_slug === c.slug).length,
    }));
    return send(res, 200, { data });
  }

  if (route === 'settings.php' && req.method === 'GET') {
    const key = url.searchParams.get('key');
    if (key) return send(res, 200, { value: fx.settings[key] ?? null });
    return send(res, 200, fx.settings);
  }

  if (route === 'reviews.php') {
    if (req.method === 'POST') {
      await readBody(req);
      return send(res, 200, { success: true, message: 'Review submitted for moderation' });
    }
    const pid = url.searchParams.get('product_id');
    return send(res, 200, pid ? fx.reviews.filter((r) => r.product_id === pid) : fx.reviews);
  }

  if (route === 'coupons.php' && req.method === 'GET') {
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const c = fx.coupons[code];
    if (!c) return send(res, 200, { valid: false, error: 'Invalid or expired coupon code' });
    return send(res, 200, { valid: true, coupon: c });
  }

  if (route === 'orders.php' && req.method === 'POST') {
    const data = await readBody(req);
    await sleep(orderDelayMs);
    for (const f of ['customerName', 'customerPhone', 'district', 'address']) {
      if (!data[f]) return send(res, 400, { success: false, error: `Missing required field: ${f}` });
    }
    const phone = String(data.customerPhone).replace(/\D/g, '');
    if (!/^01[3-9]\d{8}$/.test(phone)) return send(res, 400, { success: false, error: 'Invalid phone number format' });
    if (String(data.address).includes('FAIL')) {
      return send(res, 400, { success: false, error: 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
    }
    let subtotal = 0;
    const items = [];
    for (const it of data.items || []) {
      const p = fx.products.find((x) => String(x.id) === String(it.productId));
      const qty = Math.max(1, Number(it.quantity) || 1);
      if (!p) return send(res, 400, { success: false, error: 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
      if (p.stock < qty) return send(res, 400, { success: false, error: 'অর্ডার তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
      subtotal += p.price * qty; // server price — client price is ignored, like orders.php
      items.push({ product_name: p.name, variant: it.variant || null, quantity: qty, price: p.price, total: p.price * qty });
    }
    if (!items.length) return send(res, 400, { success: false, error: 'At least one item is required' });
    const delivery = deliveryFor(data.district, subtotal);
    const discount = couponDiscount(data.couponCode, subtotal);
    const total = Math.max(0, subtotal + delivery - discount);
    const orderId = `IM${Math.random().toString(16).slice(2, 10).toUpperCase()}${String(Date.now()).slice(-4)}`;
    orders.push({
      orderId, customerName: data.customerName, phone, district: data.district, payment: data.payment,
      paymentPhone: data.paymentPhone || null, paymentTxnId: data.paymentTxnId || null,
      couponCode: data.couponCode || null, subtotal, delivery, discount, total, items,
      clientTotal: data.total, status: 'pending', createdAt: new Date().toISOString(),
    });
    return send(res, 201, { success: true, orderId, id: orders.length, total, delivery, discount });
  }

  if (route === 'track-order.php' && req.method === 'GET') {
    const phone = (url.searchParams.get('phone') || '').replace(/\D/g, '');
    const oid = url.searchParams.get('order_id');
    if (!phone) return send(res, 400, { error: 'ফোন নম্বর দিন' });
    if (!/^01[3-9]\d{8}$/.test(phone)) return send(res, 400, { error: 'সঠিক ফোন নম্বর দিন' });
    const shape = (o) => ({
      orderId: o.orderId, customerName: o.customerName, district: o.district, status: o.status,
      trackingNumber: null, courierName: null, subtotal: o.subtotal, delivery: o.delivery,
      discount: o.discount, total: o.total, payment: o.payment, createdAt: o.createdAt, items: o.items,
    });
    const mine = orders.filter((o) => o.phone === phone);
    if (oid) {
      const o = mine.find((x) => x.orderId === oid);
      if (!o) return send(res, 404, { error: 'অর্ডার পাওয়া যায়নি। অর্ডার আইডি ও ফোন নম্বর সঠিক কিনা দেখুন।' });
      return send(res, 200, { success: true, order: shape(o) });
    }
    if (!mine.length) return send(res, 404, { error: 'এই ফোন নম্বরে কোনো অর্ডার পাওয়া যায়নি।' });
    return send(res, 200, { success: true, orders: mine.map(shape) });
  }

  if (route === 'fraud-check.php') {
    await readBody(req);
    return send(res, 200, { success: true, riskLevel: 'low', riskScore: 0, codBlocked: false });
  }

  if (route === 'courier/payment.php' && url.searchParams.has('public')) {
    return send(res, 200, { success: true, data: fx.paymentGateways });
  }

  if (route === 'tracking-config.php') return send(res, 200, {});
  if (route.startsWith('track/')) { await readBody(req); return send(res, 200, { success: true }); }
  if (route === 'subscribers.php') { await readBody(req); return send(res, 200, { success: true }); }

  if (route === 'customer-auth.php') {
    const body = await readBody(req);
    const loggedIn = /(?:^|;\s*)mock_customer=1/.test(req.headers.cookie || '');
    const customer = { id: 1, name: 'টেস্ট গ্রাহক', email: 'test@example.com', phone: '01700000001' };
    if (body.action === 'verify') return send(res, 200, loggedIn ? { valid: true, customer } : { valid: false });
    if (body.action === 'login') {
      if (body.email === 'test@example.com' && body.password === 'secret123') {
        return send(res, 200, { success: true, customer }, { 'Set-Cookie': 'mock_customer=1; Path=/; HttpOnly; SameSite=Strict' });
      }
      return send(res, 401, { error: 'ইমেইল বা পাসওয়ার্ড সঠিক নয়' });
    }
    if (body.action === 'logout') return send(res, 200, { success: true }, { 'Set-Cookie': 'mock_customer=; Path=/; Max-Age=0' });
    return send(res, 400, { error: 'Unsupported in mock' });
  }

  return send(res, 404, { success: false, error: `Not mocked: ${route}` });
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/__mock/orders') return send(res, 200, orders);
  if (url.pathname === '/__mock/reset' && req.method === 'POST') { orders.length = 0; return send(res, 200, { ok: true }); }
  if (url.pathname === '/__mock/mode' && req.method === 'POST') {
    const body = await readBody(req);
    mode = body.mode === 'down' ? 'down' : 'ok';
    return send(res, 200, { mode });
  }

  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);

  if (url.pathname.startsWith('/fixture-images/')) {
    return serveFile(res, path.join(imagesDir, path.basename(url.pathname)));
  }

  const safe = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  const filePath = path.join(distDir, safe);
  if (filePath.startsWith(distDir) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return serveFile(res, filePath);
  }
  return serveFile(res, path.join(distDir, 'index.html')); // SPA fallback
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[mock] storefront ${distDir}`);
  console.log(`[mock] http://127.0.0.1:${port}  mode=${mode}`);
});

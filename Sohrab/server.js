// Sohrab Markaz Store — standalone server.
//
// Zero dependencies: Node's built-in http/fs only. Data lives in
// data/db.json (products, orders, settings). Port of the original Hatch
// Space server actions (see ../hatch-space-original/server/src/actions.ts):
// same import dedupe-by-SKU rules, same COD order math, same defaults
// (delivery Rs 250, free at Rs 5,000+).
//
// Admin (Manage) endpoints require the x-admin-key header to match the
// ADMIN_KEY environment variable. Set a strong ADMIN_KEY before deploying
// publicly — see README.md.

import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ADMIN_KEY || "sohrab-admin";

const DEFAULT_DB = {
  products: [],
  orders: [],
  settings: { deliveryFee: 250, freeAbove: 5000 },
  nextProductId: 1,
  nextOrderId: 1,
};

let db = null;
let writeChain = Promise.resolve();

async function loadDb() {
  await mkdir(DATA_DIR, { recursive: true });
  if (!existsSync(DB_FILE)) {
    db = structuredClone(DEFAULT_DB);
    await persist();
    return;
  }
  try {
    const parsed = JSON.parse(await readFile(DB_FILE, "utf8"));
    db = { ...structuredClone(DEFAULT_DB), ...parsed };
  } catch {
    db = structuredClone(DEFAULT_DB);
  }
}

function persist() {
  const snapshot = JSON.stringify(db, null, 2);
  writeChain = writeChain.then(() => writeFile(DB_FILE, snapshot, "utf8"));
  return writeChain;
}

// ---------- helpers ----------

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 5_000_000) {
        reject(new Error("Request body bohat bara hai."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error("JSON samajh nahi aaya."));
      }
    });
    req.on("error", reject);
  });
}

function requireAdmin(req, res) {
  if (req.headers["x-admin-key"] !== ADMIN_KEY) {
    sendJson(res, 401, {
      error: "Ye action sirf store owner ke liye hai. Manage tab mein sahi Admin Key dein.",
    });
    return false;
  }
  return true;
}

const isIntIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const cleanStr = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const STOCK_STATUSES = ["in_stock", "low", "out"];
const STOCK_LOCATIONS = ["pakistan", "china", "unknown"];
const ORDER_STATUSES = ["new", "placed_markaz", "delivered", "cancelled"];

function productOut(p, includeCost) {
  return {
    id: p.id,
    sku: p.sku,
    title: p.title,
    description: p.description,
    category: p.category,
    price: p.price,
    costPrice: includeCost ? (p.costPrice ?? null) : null,
    compareAtPrice: p.compareAtPrice ?? null,
    imageUrl: p.imageUrl ?? null,
    stockStatus: p.stockStatus,
    stockLocation: p.stockLocation,
    source: p.source,
    published: !!p.published,
    variants: p.variants ?? null,
    createdAt: p.createdAt,
  };
}

function orderOut(o) {
  return {
    id: o.id,
    customerName: o.customerName,
    phone: o.phone,
    city: o.city,
    address: o.address,
    notes: o.notes,
    items: o.items,
    subtotal: o.subtotal,
    deliveryFee: o.deliveryFee,
    total: o.total,
    status: o.status,
    createdAt: o.createdAt,
  };
}

// ---------- API ----------

async function handleApi(req, res, url) {
  const route = url.pathname;

  // Public storefront: published products only, cost prices stripped.
  if (req.method === "GET" && route === "/api/store") {
    const products = db.products
      .filter((p) => p.published)
      .sort((a, b) => b.id - a.id)
      .map((p) => productOut(p, false));
    return sendJson(res, 200, { products, settings: db.settings });
  }

  // Owner manage read: everything, including cost prices.
  if (req.method === "GET" && route === "/api/manage") {
    if (!requireAdmin(req, res)) return;
    const products = [...db.products]
      .sort((a, b) => b.id - a.id)
      .map((p) => productOut(p, true));
    return sendJson(res, 200, { products, settings: db.settings });
  }

  // Markaz CSV import. Rows arrive already parsed/mapped by the client
  // (public/csv.js). Dedupe by SKU: existing SKU updates, new SKU inserts.
  // Selling price: explicit price wins; otherwise cost + marginPercent.
  if (req.method === "POST" && route === "/api/import") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
    const marginPercent =
      typeof body.marginPercent === "number" && body.marginPercent >= 0 && body.marginPercent <= 500
        ? body.marginPercent
        : undefined;
    if (rows.length === 0) return sendJson(res, 400, { error: "Import ke liye koi row nahi mili." });

    const bySku = new Map(db.products.map((p) => [p.sku.toLowerCase(), p]));
    const usedSkus = new Set(bySku.keys());
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const notes = [];

    rows.forEach((row, index) => {
      const title = cleanStr(row.title, 300);
      if (!title) {
        skipped += 1;
        return;
      }
      let price = isIntIn(row.price, 1, 100_000_000) ? row.price : undefined;
      const costPrice = isIntIn(row.costPrice, 1, 100_000_000) ? row.costPrice : undefined;
      if (price === undefined && costPrice) {
        if (marginPercent !== undefined) {
          price = Math.round(costPrice * (1 + marginPercent / 100));
        } else {
          price = costPrice;
          if (notes.length < 8)
            notes.push(`"${title}": selling price cost ke barabar rakhi hai — margin set karke dobara import karein ya price edit kar dein.`);
        }
      }
      if (price === undefined) {
        skipped += 1;
        if (notes.length < 8) notes.push(`Row ${index + 1} ("${title}") skip hua: price mojood nahi.`);
        return;
      }

      let sku = cleanStr(row.sku, 120);
      if (!sku) {
        const base =
          title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "product";
        sku = `SOHRAB-${base}-${index + 1}`;
        let n = 2;
        while (usedSkus.has(sku.toLowerCase())) {
          sku = `SOHRAB-${base}-${index + 1}-${n}`;
          n += 1;
        }
      }

      const imageUrl =
        typeof row.imageUrl === "string" && /^https?:\/\//i.test(row.imageUrl) ? row.imageUrl.slice(0, 2000) : undefined;
      const prior = bySku.get(sku.toLowerCase());
      const now = new Date().toISOString();
      if (prior) {
        prior.title = title;
        prior.description = cleanStr(row.description, 5000) || prior.description;
        prior.category = cleanStr(row.category, 120) || prior.category;
        prior.price = price;
        prior.costPrice = costPrice ?? prior.costPrice ?? null;
        prior.compareAtPrice = isIntIn(row.compareAtPrice, 1, 100_000_000) ? row.compareAtPrice : (prior.compareAtPrice ?? null);
        prior.imageUrl = imageUrl ?? prior.imageUrl ?? null;
        prior.stockStatus = STOCK_STATUSES.includes(row.stockStatus) ? row.stockStatus : prior.stockStatus;
        prior.stockLocation = STOCK_LOCATIONS.includes(row.stockLocation) ? row.stockLocation : prior.stockLocation;
        prior.variants = cleanStr(row.variants, 1000) || prior.variants || null;
        prior.updatedAt = now;
        updated += 1;
      } else {
        const created = {
          id: db.nextProductId++,
          sku,
          title,
          description: cleanStr(row.description, 5000),
          category: cleanStr(row.category, 120) || "General",
          price,
          costPrice: costPrice ?? null,
          compareAtPrice: isIntIn(row.compareAtPrice, 1, 100_000_000) ? row.compareAtPrice : null,
          imageUrl: imageUrl ?? null,
          stockStatus: STOCK_STATUSES.includes(row.stockStatus) ? row.stockStatus : "in_stock",
          stockLocation: STOCK_LOCATIONS.includes(row.stockLocation) ? row.stockLocation : "unknown",
          source: "import",
          published: true,
          variants: cleanStr(row.variants, 1000) || null,
          createdAt: now,
          updatedAt: now,
        };
        db.products.push(created);
        bySku.set(sku.toLowerCase(), created);
        usedSkus.add(sku.toLowerCase());
        inserted += 1;
      }
    });

    await persist();
    return sendJson(res, 200, { inserted, updated, skipped, notes });
  }

  // Manual product add.
  if (req.method === "POST" && route === "/api/products") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const sku = cleanStr(body.sku, 120);
    const title = cleanStr(body.title, 300);
    if (!sku || !title || !isIntIn(body.price, 1, 100_000_000))
      return sendJson(res, 400, { error: "SKU, title aur sahi price lazmi hai." });
    if (db.products.some((p) => p.sku.toLowerCase() === sku.toLowerCase()))
      return sendJson(res, 400, { error: `SKU "${sku}" pehle se mojood hai.` });
    const now = new Date().toISOString();
    const created = {
      id: db.nextProductId++,
      sku,
      title,
      description: cleanStr(body.description, 5000),
      category: cleanStr(body.category, 120) || "General",
      price: body.price,
      costPrice: isIntIn(body.costPrice, 0, 100_000_000) ? body.costPrice : null,
      compareAtPrice: isIntIn(body.compareAtPrice, 1, 100_000_000) ? body.compareAtPrice : null,
      imageUrl: typeof body.imageUrl === "string" && /^https?:\/\//i.test(body.imageUrl) ? body.imageUrl.slice(0, 2000) : null,
      stockStatus: STOCK_STATUSES.includes(body.stockStatus) ? body.stockStatus : "in_stock",
      stockLocation: STOCK_LOCATIONS.includes(body.stockLocation) ? body.stockLocation : "unknown",
      source: "manual",
      published: true,
      variants: null,
      createdAt: now,
      updatedAt: now,
    };
    db.products.push(created);
    await persist();
    return sendJson(res, 200, { id: created.id });
  }

  // Product edit / delete: /api/products/:id
  const productMatch = route.match(/^\/api\/products\/(\d+)$/);
  if (productMatch && req.method === "PUT") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const product = db.products.find((p) => p.id === Number(productMatch[1]));
    if (!product) return sendJson(res, 404, { error: "Product nahi mila." });
    const title = cleanStr(body.title, 300);
    if (!title || !isIntIn(body.price, 1, 100_000_000))
      return sendJson(res, 400, { error: "Title aur sahi price lazmi hai." });
    product.title = title;
    product.description = cleanStr(body.description, 5000);
    product.category = cleanStr(body.category, 120) || product.category;
    product.price = body.price;
    product.costPrice = isIntIn(body.costPrice, 0, 100_000_000) ? body.costPrice : null;
    // compareAtPrice is only changed when the caller actually sends it,
    // so editing a product from Manage never wipes its sale price.
    if (body.compareAtPrice !== undefined)
      product.compareAtPrice = isIntIn(body.compareAtPrice, 1, 100_000_000) ? body.compareAtPrice : null;
    product.stockStatus = STOCK_STATUSES.includes(body.stockStatus) ? body.stockStatus : product.stockStatus;
    product.stockLocation = STOCK_LOCATIONS.includes(body.stockLocation) ? body.stockLocation : product.stockLocation;
    if (typeof body.published === "boolean") product.published = body.published;
    product.updatedAt = new Date().toISOString();
    await persist();
    return sendJson(res, 200, { ok: true });
  }
  if (productMatch && req.method === "DELETE") {
    if (!requireAdmin(req, res)) return;
    db.products = db.products.filter((p) => p.id !== Number(productMatch[1]));
    await persist();
    return sendJson(res, 200, { ok: true });
  }

  // COD checkout (public). Prices are recomputed from stored products —
  // client-sent prices are never trusted.
  if (req.method === "POST" && route === "/api/orders") {
    const body = await readBody(req);
    const customerName = cleanStr(body.customerName, 120);
    const phone = cleanStr(body.phone, 30);
    const city = cleanStr(body.city, 80);
    const address = cleanStr(body.address, 500);
    const notes = cleanStr(body.notes, 500);
    const itemsIn = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    if (customerName.length < 2 || phone.length < 7 || city.length < 2 || address.length < 8 || itemsIn.length === 0)
      return sendJson(res, 400, { error: "Name, mobile, city, mukammal address aur kam az kam ek product lazmi hai." });

    const items = [];
    let subtotal = 0;
    for (const item of itemsIn) {
      const product = db.products.find((p) => p.id === item.productId);
      if (!product || !product.published)
        return sendJson(res, 400, { error: "Ek product ab available nahi hai. Cart refresh karein." });
      if (product.stockStatus === "out")
        return sendJson(res, 400, { error: `"${product.title}" out of stock hai.` });
      const qty = isIntIn(item.qty, 1, 20) ? item.qty : 1;
      items.push({ productId: product.id, sku: product.sku, title: product.title, qty, price: product.price });
      subtotal += product.price * qty;
    }
    const deliveryFee = subtotal >= db.settings.freeAbove ? 0 : db.settings.deliveryFee;
    const order = {
      id: db.nextOrderId++,
      customerName,
      phone,
      city,
      address,
      notes,
      items,
      subtotal,
      deliveryFee,
      total: subtotal + deliveryFee,
      status: "new",
      createdAt: new Date().toISOString(),
    };
    db.orders.push(order);
    await persist();
    return sendJson(res, 200, { orderId: order.id, total: order.total, deliveryFee });
  }

  if (req.method === "GET" && route === "/api/orders") {
    if (!requireAdmin(req, res)) return;
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 200);
    const orders = [...db.orders].sort((a, b) => b.id - a.id).slice(0, limit).map(orderOut);
    return sendJson(res, 200, { orders });
  }

  const orderMatch = route.match(/^\/api\/orders\/(\d+)\/status$/);
  if (orderMatch && req.method === "PUT") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    if (!ORDER_STATUSES.includes(body.status))
      return sendJson(res, 400, { error: "Status ghalat hai." });
    const order = db.orders.find((o) => o.id === Number(orderMatch[1]));
    if (!order) return sendJson(res, 404, { error: "Order nahi mila." });
    order.status = body.status;
    await persist();
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === "PUT" && route === "/api/settings") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    if (!isIntIn(body.deliveryFee, 0, 100_000) || !isIntIn(body.freeAbove, 0, 10_000_000))
      return sendJson(res, 400, { error: "Delivery fee aur free-above sahi numbers mein dein." });
    db.settings = { deliveryFee: body.deliveryFee, freeAbove: body.freeAbove };
    await persist();
    return sendJson(res, 200, db.settings);
  }

  return sendJson(res, 404, { error: "Route nahi mila." });
}

// ---------- static files ----------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

async function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
    // SPA-style fallback: unknown paths get the app shell.
    const index = await readFile(path.join(PUBLIC_DIR, "index.html"));
    res.writeHead(200, { "content-type": MIME[".html"] });
    return res.end(index);
  }
  const data = await readFile(filePath);
  res.writeHead(200, { "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
  return res.end(data);
}

await loadDb();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    return await serveStatic(req, res, url);
  } catch (err) {
    return sendJson(res, 500, { error: err instanceof Error ? err.message : "Server error." });
  }
}).listen(PORT, () => {
  console.log(`Sohrab Markaz Store chal raha hai: http://localhost:${PORT}`);
  if (ADMIN_KEY === "sohrab-admin") {
    console.warn("WARNING: ADMIN_KEY default par hai. Deploy se pehle strong ADMIN_KEY set karein (README dekhein).");
  }
});

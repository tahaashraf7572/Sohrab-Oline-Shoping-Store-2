// Sohrab Markaz Store — standalone frontend.
// Clean minimal storefront (white, simple header, product page, cart
// drawer, two-column checkout) + owner Manage tab with Markaz CSV import.
// Data comes from the REST API in ../server.js; CSV parsing lives in
// ./csv.js (same column mapping as the original store).

import { parseCsv, mapCsvToImportRows, SAMPLE_CSV } from "./csv.js";

const CATEGORIES = [
  "Fashion & Apparel",
  "Beauty & Skincare",
  "Mobile & Tech Accessories",
  "Home, Kitchen & Gadgets",
  "Health, Fitness & Baby Care",
];

const rs = (n) => `Rs ${Number(n).toLocaleString("en-US")}`;
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const state = {
  view: "store",
  products: [],
  settings: { deliveryFee: 250, freeAbove: 5000 },
  category: "Sab",
  query: "",
  cart: JSON.parse(localStorage.getItem("sohrab-cart") || "[]"),
  adminKey: sessionStorage.getItem("sohrab-admin-key") || "",
  manage: null,
  orders: [],
  preview: null,
  importResult: null,
  notice: "",
  productId: null,
  variant: "",
  qty: 1,
};

const views = {
  store: document.getElementById("view-store"),
  product: document.getElementById("view-product"),
  checkout: document.getElementById("view-checkout"),
  manage: document.getElementById("view-manage"),
};
const $drawer = document.getElementById("drawer-root");
const $toast = document.getElementById("toast");

function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => ($toast.hidden = true), 3200);
}

async function api(path, { method = "GET", body, admin = false } = {}) {
  const headers = { "content-type": "application/json" };
  if (admin) headers["x-admin-key"] = state.adminKey;
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Kuch ghalat ho gaya. Dobara koshish karein.");
  return data;
}

function showView(name) {
  state.view = name;
  for (const [key, el] of Object.entries(views)) el.hidden = key !== name;
  window.scrollTo({ top: 0 });
}

function saveCart() {
  localStorage.setItem("sohrab-cart", JSON.stringify(state.cart));
  document.getElementById("cart-count").textContent = String(
    state.cart.reduce((sum, i) => sum + i.qty, 0),
  );
}

function cartDetailed() {
  return state.cart
    .map((item) => {
      const p = state.products.find((x) => x.id === item.productId);
      return p ? { ...item, title: p.title, sku: p.sku, price: p.price, imageUrl: p.imageUrl, variants: p.variants } : null;
    })
    .filter(Boolean);
}

function cartTotals() {
  const lines = cartDetailed();
  const subtotal = lines.reduce((s, i) => s + i.price * i.qty, 0);
  const deliveryFee = lines.length === 0 || subtotal >= state.settings.freeAbove ? 0 : state.settings.deliveryFee;
  return { lines, subtotal, deliveryFee, total: subtotal + deliveryFee };
}

// ---------- Storefront ----------

function discountPct(p) {
  return p.compareAtPrice && p.compareAtPrice > p.price
    ? Math.round((1 - p.price / p.compareAtPrice) * 100)
    : 0;
}

function productCard(p) {
  const off = discountPct(p);
  return `
  <article class="card" data-open="${p.id}" tabindex="0" role="link" aria-label="${esc(p.title)}">
    <div class="card-media">
      ${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.title)}" loading="lazy" onerror="this.remove()" />` : `<span class="no-img">${esc(p.title)}</span>`}
      ${p.stockStatus === "out" ? `<span class="badge-out">Sold out</span>` : off ? `<span class="badge-sale">Sale</span>` : ""}
    </div>
    <div class="card-info">
      <span class="card-vendor">Sohrab</span>
      <h3 class="card-title">${esc(p.title)}</h3>
      <div class="card-price">
        <span>${rs(p.price)}</span>
        ${off ? `<span class="compare">${rs(p.compareAtPrice)}</span><span class="save">${off}% off</span>` : ""}
      </div>
      <button type="button" class="card-quick" data-add="${p.id}" ${p.stockStatus === "out" ? "disabled" : ""}>
        ${p.stockStatus === "out" ? "Sold out" : "Add to cart"}
      </button>
    </div>
  </article>`;
}

function renderStore() {
  const cats = ["Sab", ...new Set([...CATEGORIES, ...state.products.map((p) => p.category)])];
  const visible = state.products.filter((p) => {
    const matchesCategory = state.category === "Sab" || p.category === state.category;
    const q = state.query.trim().toLowerCase();
    const matchesQuery = !q || `${p.title} ${p.category} ${p.description}`.toLowerCase().includes(q);
    return matchesCategory && matchesQuery;
  });

  views.store.innerHTML = `
  <section class="hero">
    <img src="./images/hero.webp" alt="Sohrab — fashion, beauty aur tech essentials" />
    <div class="hero-copy">
      <div class="page-width" style="width:100%">
        <div class="hero-box">
          <p class="kicker">Cash on Delivery · Poore Pakistan Mein</p>
          <h1>Premium Shopping, Pakistan Bhar Mein</h1>
          <p>Fashion, beauty, tech aur home essentials — quality products, munasib prices aur Cash on Delivery ke sath.</p>
          <button type="button" class="btn btn-solid" id="hero-shop">Shop Collection</button>
        </div>
      </div>
    </div>
  </section>
  <section class="highlights">
    <div class="page-width highlights-inner">
      <div><div class="h-title">Cash on Delivery</div><div class="h-sub">Payment product milne par</div></div>
      <div><div class="h-title">Delivery ${rs(state.settings.deliveryFee)}</div><div class="h-sub">${rs(state.settings.freeAbove)}+ par free</div></div>
      <div><div class="h-title">Quality Checked</div><div class="h-sub">Markaz verified suppliers</div></div>
      <div><div class="h-title">Easy Order</div><div class="h-sub">WhatsApp par confirmation</div></div>
    </div>
  </section>
  <div class="page-width">
    <div class="collection-head">
      <h2>${state.category === "Sab" ? "Featured Products" : esc(state.category)}</h2>
      <p>${state.query ? `Search: “${esc(state.query)}”` : "Markaz se import kiye gaye products — sab Cash on Delivery par."}</p>
      <div class="chips" role="group" aria-label="Category filter">
        ${cats.map((c) => `<button type="button" class="chip ${c === state.category ? "active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}
      </div>
      <p class="result-count">${visible.length} products</p>
    </div>
    ${
      visible.length === 0
        ? `<div class="empty">
             <h2>${state.products.length === 0 ? "Store Abhi Khaali Hai" : "Koi Product Nahi Mila"}</h2>
             <p>${state.products.length === 0 ? "Markaz mein products favourite karein, CSV export karein aur Manage (account icon) se import karein — products yahan live ho jayenge." : "Search ya category badal kar dobara dekhein."}</p>
             ${state.products.length === 0 ? `<button type="button" class="btn btn-solid" id="empty-import">Pehla Import Karein</button>` : ""}
           </div>`
        : `<div class="grid">${visible.map(productCard).join("")}</div>`
    }
  </div>`;

  views.store.querySelectorAll("[data-cat]").forEach((b) =>
    b.addEventListener("click", () => {
      state.category = b.dataset.cat;
      renderStore();
    }),
  );
  views.store.querySelectorAll("[data-add]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      addToCart(Number(b.dataset.add), 1);
      openCart();
    }),
  );
  views.store.querySelectorAll("[data-open]").forEach((card) => {
    card.addEventListener("click", () => openProduct(Number(card.dataset.open)));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter") openProduct(Number(card.dataset.open));
    });
  });
  document.getElementById("hero-shop")?.addEventListener("click", () =>
    document.querySelector(".collection-head")?.scrollIntoView({ behavior: "smooth" }),
  );
  document.getElementById("empty-import")?.addEventListener("click", () => showView("manage"));
}

// ---------- Product page ----------

function variantList(p) {
  if (!p.variants) return [];
  return p.variants.split(/[·|/]/).map((v) => v.trim()).filter(Boolean);
}

function openProduct(id) {
  state.productId = id;
  state.qty = 1;
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  state.variant = variantList(p)[0] || "";
  renderProduct();
  showView("product");
}

function renderProduct() {
  const p = state.products.find((x) => x.id === state.productId);
  if (!p) return showView("store");
  const off = discountPct(p);
  const variants = variantList(p);
  const stockLine =
    p.stockStatus === "out"
      ? "Sold out — abhi available nahi hai."
      : p.stockStatus === "low"
        ? "Sirf kuch pieces bache hain — jaldi order karein."
        : "In stock, order ke liye ready hai.";
  const locationLine =
    p.stockLocation === "pakistan"
      ? "Pakistan stock — delivery aam tor par 2–4 din."
      : p.stockLocation === "china"
        ? "China stock — delivery mein zyada din lag sakte hain."
        : "";

  views.product.innerHTML = `
  <div class="page-width">
    <div class="product">
      <div class="product-media">
        ${p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="${esc(p.title)}" onerror="this.remove()" />` : `<span class="no-img">${esc(p.title)}</span>`}
        ${p.stockStatus === "out" ? `<span class="badge-out">Sold out</span>` : off ? `<span class="badge-sale">Sale</span>` : ""}
      </div>
      <div class="product-info">
        <p class="p-vendor">Sohrab · ${esc(p.category)}</p>
        <h1 class="p-title">${esc(p.title)}</h1>
        <div class="p-price">
          <span>${rs(p.price)}</span>
          ${off ? `<span class="compare">${rs(p.compareAtPrice)}</span><span class="save">Save ${off}%</span>` : ""}
        </div>
        <p class="p-tax">Cash on Delivery · Delivery ${rs(state.settings.deliveryFee)}, ${rs(state.settings.freeAbove)}+ par free</p>
        ${
          variants.length
            ? `<p class="p-label">Variant: <span id="variant-name">${esc(state.variant)}</span></p>
               <div class="variant-row">${variants.map((v) => `<button type="button" class="variant-pill ${v === state.variant ? "active" : ""}" data-variant="${esc(v)}">${esc(v)}</button>`).join("")}</div>`
            : ""
        }
        <p class="p-label">Quantity</p>
        <div class="qty-box">
          <button type="button" id="qty-dec" aria-label="Quantity kam karein">−</button>
          <span id="qty-val">${state.qty}</span>
          <button type="button" id="qty-inc" aria-label="Quantity barhayein">+</button>
        </div>
        <div class="p-actions">
          <button type="button" class="btn btn-outline" id="p-add" ${p.stockStatus === "out" ? "disabled" : ""}>Add to cart</button>
          <button type="button" class="btn btn-solid" id="p-buy" ${p.stockStatus === "out" ? "disabled" : ""}>Buy it now — COD</button>
        </div>
        ${p.description ? `<p class="p-desc">${esc(p.description)}</p>` : ""}
        <div class="details-box">
          <details open>
            <summary>Delivery & Payment</summary>
            <p>Cash on Delivery — payment sirf product milne par. Delivery ${rs(state.settings.deliveryFee)}, aur ${rs(state.settings.freeAbove)} ya zyada ke order par bilkul free.</p>
          </details>
          <details>
            <summary>Stock</summary>
            <p>${stockLine}${locationLine ? ` ${locationLine}` : ""}</p>
          </details>
        </div>
        <div class="p-meta">
          <span>SKU: ${esc(p.sku)}</span>
          <span>Category: ${esc(p.category)}</span>
        </div>
        <a class="back-link" href="#" id="p-back">← Shopping jari rakhein</a>
      </div>
    </div>
  </div>`;

  views.product.querySelectorAll("[data-variant]").forEach((b) =>
    b.addEventListener("click", () => {
      state.variant = b.dataset.variant;
      renderProduct();
    }),
  );
  document.getElementById("qty-inc").addEventListener("click", () => {
    state.qty = Math.min(state.qty + 1, 20);
    document.getElementById("qty-val").textContent = String(state.qty);
  });
  document.getElementById("qty-dec").addEventListener("click", () => {
    state.qty = Math.max(state.qty - 1, 1);
    document.getElementById("qty-val").textContent = String(state.qty);
  });
  document.getElementById("p-add")?.addEventListener("click", () => {
    addToCart(p.id, state.qty, state.variant);
    openCart();
  });
  document.getElementById("p-buy")?.addEventListener("click", () => {
    addToCart(p.id, state.qty, state.variant, true);
    openCheckout();
  });
  document.getElementById("p-back").addEventListener("click", (e) => {
    e.preventDefault();
    showView("store");
  });
}

function addToCart(productId, qty = 1, variant = "", silent = false) {
  const key = (i) => `${i.productId}::${i.variant || ""}`;
  const line = state.cart.find((i) => key(i) === `${productId}::${variant || ""}`);
  if (line) line.qty = Math.min(line.qty + qty, 20);
  else state.cart.push({ productId, qty, variant: variant || undefined });
  saveCart();
  if (!silent) toast("Cart mein add ho gaya.");
}

// ---------- Cart drawer ----------

function closeDrawer() {
  $drawer.innerHTML = "";
}

function openCart() {
  const { lines, subtotal } = cartTotals();
  const remaining = Math.max(state.settings.freeAbove - subtotal, 0);
  const progress = Math.min(100, Math.round((subtotal / state.settings.freeAbove) * 100));

  $drawer.innerHTML = `
  <div class="drawer-backdrop" id="backdrop"></div>
  <aside class="drawer" role="dialog" aria-label="Cart">
    <div class="drawer-head">
      <h2>Your cart ${lines.length ? `(${lines.reduce((s, i) => s + i.qty, 0)})` : ""}</h2>
      <button type="button" class="icon-btn" id="close-drawer" aria-label="Band karein">✕</button>
    </div>
    ${
      lines.length === 0
        ? `<div class="drawer-body"><div class="cart-empty">
             <p>Your cart is currently empty.</p>
             <button type="button" class="btn btn-solid" id="continue-shopping">Continue shopping</button>
           </div></div>`
        : `
    <div class="ship-progress">
      <p>${remaining > 0 ? `Free delivery ke liye sirf <strong>${rs(remaining)}</strong> aur add karein (${rs(state.settings.freeAbove)}+ par free).` : `<strong>Mubarak!</strong> Is order par delivery bilkul free hai.`}</p>
      <div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div>
    </div>
    <div class="drawer-body">
      ${lines
        .map(
          (i, idx) => `
      <div class="cart-line">
        <div class="cart-thumb">${i.imageUrl ? `<img src="${esc(i.imageUrl)}" alt="" onerror="this.remove()" />` : ""}</div>
        <div>
          <div class="cart-line-top">
            <span class="cart-line-title">${esc(i.title)}</span>
            <span>${rs(i.price * i.qty)}</span>
          </div>
          <div class="cart-line-meta">SKU: ${esc(i.sku)}${i.variant ? ` · ${esc(i.variant)}` : ""}<br />${rs(i.price)} each</div>
          <div class="cart-line-bottom">
            <span class="qty-mini">
              <button type="button" data-dec="${idx}" aria-label="Kam karein">−</button>
              <span>${i.qty}</span>
              <button type="button" data-inc="${idx}" aria-label="Barhayein">+</button>
            </span>
            <button type="button" class="remove-link" data-remove="${idx}">Remove</button>
          </div>
        </div>
      </div>`,
        )
        .join("")}
    </div>
    <div class="drawer-foot">
      <div class="subtotal-row"><span>Subtotal</span><span>${rs(subtotal)}</span></div>
      <button type="button" class="btn btn-solid btn-block" id="to-checkout">Check out — Cash on Delivery</button>
      <p class="drawer-taxes">Delivery checkout par calculate hogi · Payment Cash on Delivery</p>
    </div>`
    }
  </aside>`;

  document.getElementById("backdrop").addEventListener("click", closeDrawer);
  document.getElementById("close-drawer").addEventListener("click", closeDrawer);
  document.getElementById("continue-shopping")?.addEventListener("click", closeDrawer);
  $drawer.querySelectorAll("[data-inc]").forEach((b) =>
    b.addEventListener("click", () => {
      state.cart[Number(b.dataset.inc)].qty = Math.min(state.cart[Number(b.dataset.inc)].qty + 1, 20);
      saveCart();
      openCart();
    }),
  );
  $drawer.querySelectorAll("[data-dec]").forEach((b) =>
    b.addEventListener("click", () => {
      state.cart[Number(b.dataset.dec)].qty -= 1;
      state.cart = state.cart.filter((i) => i.qty > 0);
      saveCart();
      openCart();
    }),
  );
  $drawer.querySelectorAll("[data-remove]").forEach((b) =>
    b.addEventListener("click", () => {
      state.cart.splice(Number(b.dataset.remove), 1);
      saveCart();
      openCart();
    }),
  );
  document.getElementById("to-checkout")?.addEventListener("click", () => {
    closeDrawer();
    openCheckout();
  });
}

// ---------- Checkout (clean two-column page) ----------

function openCheckout() {
  if (cartDetailed().length === 0) return showView("store");
  renderCheckout();
  showView("checkout");
}

function renderCheckout() {
  const { lines, subtotal, deliveryFee, total } = cartTotals();

  views.checkout.innerHTML = `
  <div class="checkout-wrap">
    <div class="checkout">
      <div class="checkout-form-col">
        <form id="checkout-form" novalidate>
          <h2>Delivery</h2>
          <div class="field"><label for="co-name">Poora Naam</label>
            <input id="co-name" required minlength="2" placeholder="Maslan: Ali Raza" autocomplete="name" /></div>
          <div class="field"><label for="co-phone">Mobile Number (WhatsApp)</label>
            <input id="co-phone" required minlength="7" inputmode="tel" placeholder="03xx-xxxxxxx" autocomplete="tel" /></div>
          <div class="field"><label for="co-city">Sheher (City)</label>
            <input id="co-city" required minlength="2" placeholder="Maslan: Lahore" autocomplete="address-level2" /></div>
          <div class="field"><label for="co-address">Mukammal Address</label>
            <textarea id="co-address" required minlength="8" rows="3" placeholder="Makan no, gali, area, landmark" autocomplete="street-address"></textarea></div>
          <div class="field"><label for="co-notes">Notes (optional)</label>
            <input id="co-notes" placeholder="Size, color ya koi khas baat" /></div>

          <h2>Payment</h2>
          <div class="pay-box">
            <div class="pay-head"><span>● Cash on Delivery (COD)</span><span>${rs(total)}</span></div>
            <div class="pay-body">Payment sirf product milne par cash mein ada karein. Order ke baad hamari team WhatsApp par confirm karegi.</div>
          </div>

          <p class="error" id="co-error" hidden></p>
          <button type="submit" class="btn btn-solid btn-block" id="co-submit" style="margin-top:18px">Complete order — ${rs(total)}</button>
          <button type="button" class="back-link" id="co-back" style="border:none;background:none;cursor:pointer;padding:0">← Cart par wapas</button>
        </form>
      </div>
      <div class="checkout-summary-col" aria-label="Order summary">
        ${lines
          .map(
            (i) => `
        <div class="summary-line">
          <div class="summary-thumb">
            ${i.imageUrl ? `<img src="${esc(i.imageUrl)}" alt="" onerror="this.remove()" />` : ""}
            <span class="summary-qty">${i.qty}</span>
          </div>
          <div>
            <div class="summary-name">${esc(i.title)}</div>
            <div class="summary-variant">${esc(i.sku)}${i.variant ? ` · ${esc(i.variant)}` : ""}</div>
          </div>
          <div>${rs(i.price * i.qty)}</div>
        </div>`,
          )
          .join("")}
        <div class="summary-totals">
          <div class="row"><span>Subtotal</span><span>${rs(subtotal)}</span></div>
          <div class="row"><span>Delivery</span><span>${deliveryFee === 0 ? "Free" : rs(deliveryFee)}</span></div>
          <div class="row grand"><span>Total</span><span>${rs(total)}</span></div>
          <div class="row" style="color:var(--dim);font-size:13px"><span>Payment method</span><span>Cash on Delivery</span></div>
        </div>
      </div>
    </div>
  </div>`;

  document.getElementById("co-back").addEventListener("click", () => showView("store"));
  document.getElementById("checkout-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("co-submit");
    const err = document.getElementById("co-error");
    const form = {
      customerName: document.getElementById("co-name").value,
      phone: document.getElementById("co-phone").value,
      city: document.getElementById("co-city").value,
      address: document.getElementById("co-address").value,
      notes: document.getElementById("co-notes").value.trim(),
    };
    if (form.customerName.trim().length < 2 || form.phone.trim().length < 7 || form.city.trim().length < 2 || form.address.trim().length < 8) {
      err.textContent = "Name, mobile, city aur mukammal address sahi se bharein.";
      err.hidden = false;
      return;
    }
    // Variant choices travel inside notes, so the owner sees them in Manage
    // alongside the SKU (the server's order items keep SKU/title/qty/price).
    const variantNotes = lines.filter((i) => i.variant).map((i) => `${i.title}: ${i.variant}`).join(" | ");
    if (variantNotes) form.notes = form.notes ? `${form.notes} — Variants: ${variantNotes}` : `Variants: ${variantNotes}`;

    btn.disabled = true;
    btn.textContent = "Order ja raha hai…";
    err.hidden = true;
    try {
      const placed = await api("/api/orders", {
        method: "POST",
        body: { ...form, items: state.cart.map((i) => ({ productId: i.productId, qty: i.qty })) },
      });
      state.cart = [];
      saveCart();
      views.checkout.innerHTML = `
      <div class="page-width">
        <div class="success-wrap">
          <div class="tick">✓</div>
          <h1>Order Mil Gaya!</h1>
          <p>Order <strong>#${placed.orderId}</strong> confirm ho gaya hai. Total <strong>${rs(placed.total)}</strong>
          Cash on Delivery par ada karna hai — payment sirf product milne par. Hamari team jald WhatsApp par rabta karegi.</p>
          <button type="button" class="btn btn-solid" id="success-home">Shopping Jari Rakhein</button>
        </div>
      </div>`;
      document.getElementById("success-home").addEventListener("click", () => {
        loadStore();
        showView("store");
      });
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = `Complete order — ${rs(total)}`;
    }
  });
}

// ---------- Manage (owner) ----------

async function loadManage() {
  state.manage = await api("/api/manage", { admin: true });
  state.orders = (await api("/api/orders?limit=100", { admin: true })).orders;
  renderManage();
}

function renderManage() {
  const m = state.manage;
  if (!m) {
    views.manage.innerHTML = `
    <div class="page-width manage">
      <h2 class="section-title">Manage</h2>
      <p class="section-sub">Ye hissa sirf store owner ke liye hai. Server par jo <code>ADMIN_KEY</code> set hai, woh yahan dein.</p>
      <div class="panel">
        <div class="key-row">
          <div class="field"><label for="admin-key">Admin Key</label>
            <input id="admin-key" type="password" placeholder="ADMIN_KEY" /></div>
          <button type="button" class="btn btn-solid btn-small" id="key-go">Manage Kholein</button>
        </div>
        <p class="error" id="key-error" hidden></p>
        <p style="color:var(--dim);font-size:13.5px;margin-bottom:0">Local default key <code>sohrab-admin</code> hai — public deploy se pehle server par strong <code>ADMIN_KEY</code> lazmi set karein (standalone/README.md dekhein).</p>
      </div>
    </div>`;
    const submit = async () => {
      state.adminKey = document.getElementById("admin-key").value.trim();
      sessionStorage.setItem("sohrab-admin-key", state.adminKey);
      try {
        await loadManage();
      } catch (e) {
        const err = document.getElementById("key-error");
        err.textContent = e.message;
        err.hidden = false;
      }
    };
    document.getElementById("key-go").addEventListener("click", submit);
    document.getElementById("admin-key").addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
    });
    return;
  }

  views.manage.innerHTML = `
  <div class="page-width manage">
    ${state.notice ? `<div class="notice">${esc(state.notice)}</div>` : ""}
    ${importSectionHtml()}
    ${productsSectionHtml(m.products)}
    ${ordersSectionHtml()}
    ${settingsSectionHtml(m.settings)}
  </div>`;
  state.notice = "";
  wireImport();
  wireProducts();
  wireOrders();
  wireSettings();
}

function effectivePrice(row) {
  if (row.price && row.price > 0) return row.price;
  const marginEl = document.getElementById("margin");
  const margin = marginEl ? Number(marginEl.value) : NaN;
  if (row.costPrice && row.costPrice > 0) {
    if (Number.isFinite(margin) && margin > 0) return Math.round(row.costPrice * (1 + margin / 100));
    return row.costPrice;
  }
  return undefined;
}

function importSectionHtml() {
  const p = state.preview;
  const r = state.importResult;
  return `
  <section aria-label="Markaz import">
    <h2 class="section-title">Markaz se Import</h2>
    <p class="section-sub">Favourite → Export → Import. Products SKU ke sath store par live ho jate hain.</p>
    <div class="panel">
      <ol style="margin-top:0;color:var(--text-2)">
        <li>Markaz app mein products <strong>favourite</strong> karein.</li>
        <li><strong>Export to My Store</strong> se <strong>CSV</strong> file download karein (.xlsx nahi chalegi).</li>
        <li>File yahan upload karein, preview dekhein, phir import karein. Dobara import par SKU match se update hota hai, duplicate nahi banta.</li>
      </ol>
      <div class="key-row">
        <div class="field"><label for="import-file">Markaz Export CSV</label>
          <input id="import-file" type="file" accept=".csv,text/csv,text/plain" /></div>
        <div class="field" style="max-width:200px;flex:none"><label for="margin">Margin % (agar price na ho)</label>
          <input id="margin" type="number" min="0" max="500" placeholder="Maslan: 40" /></div>
      </div>
      <p class="error" id="import-error" hidden></p>
      ${
        p
          ? `
        <p style="margin-top:16px"><strong>${esc(p.fileName)}</strong> — ${p.rows.length} products preview:</p>
        <div class="table-scroll">
          <table>
            <thead><tr><th>SKU</th><th>Title</th><th>Category</th><th>Cost</th><th>Price</th><th>Stock</th></tr></thead>
            <tbody>
              ${p.rows.slice(0, 50).map((row) => `<tr>
                    <td>${esc(row.sku || "—")}</td><td>${esc(row.title)}</td><td>${esc(row.category || "General")}</td>
                    <td>${row.costPrice ? rs(row.costPrice) : "—"}</td>
                    <td>${effectivePrice(row) ? rs(effectivePrice(row)) : "—"}</td>
                    <td>${esc(row.stockStatus || "in_stock")} · ${esc(row.stockLocation || "unknown")}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        ${p.rows.length > 50 ? `<p style="color:var(--dim)">…aur ${p.rows.length - 50} rows (import sab ki hogi).</p>` : ""}
        <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn btn-solid btn-small" id="do-import">${p.rows.length} Products Import Karein</button>
          <button type="button" class="btn btn-outline btn-small" id="cancel-import">Cancel</button>
        </div>`
          : ""
      }
      ${
        r
          ? `<p style="font-weight:700;margin-top:16px">Import mukammal: ${r.inserted} naye products live, ${r.updated} update hue${r.skipped > 0 ? `, ${r.skipped} skip hue` : ""}.</p>
             ${r.notes?.length ? `<ul style="color:var(--dim)">${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}`
          : ""
      }
      <p style="color:var(--dim);font-size:13.5px;margin-bottom:0;margin-top:14px">
        Format samajhna ho to: <button type="button" class="btn btn-outline btn-small" id="sample-csv" style="padding:4px 12px">Sample CSV Download</button>
      </p>
    </div>
  </section>`;
}

function wireImport() {
  const fileInput = document.getElementById("import-file");
  const err = document.getElementById("import-error");
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    err.hidden = true;
    try {
      const text = await file.text();
      const { rows, headers } = mapCsvToImportRows(parseCsv(text));
      if (rows.length === 0) throw new Error("Is file mein koi product row nahi mili. Headers check karein: " + headers.join(", "));
      state.preview = { rows, headers, fileName: file.name };
      state.importResult = null;
      renderManage();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
  });
  document.getElementById("margin")?.addEventListener("input", () => {
    if (state.preview) renderManage();
  });
  document.getElementById("cancel-import")?.addEventListener("click", () => {
    state.preview = null;
    renderManage();
  });
  document.getElementById("sample-csv")?.addEventListener("click", () => {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "markaz-sample.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  document.getElementById("do-import")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Import ho raha hai…";
    try {
      const margin = Number(document.getElementById("margin")?.value);
      const result = await api("/api/import", {
        method: "POST",
        admin: true,
        body: {
          rows: state.preview.rows,
          marginPercent: Number.isFinite(margin) && margin > 0 ? margin : undefined,
        },
      });
      state.importResult = result;
      state.preview = null;
      await loadManage();
      await loadStore();
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = "Dobara Import Karein";
    }
  });
}

const STOCK_LABELS = { in_stock: "In Stock", low: "Low Stock", out: "Out of Stock" };
const LOCATION_LABELS = { pakistan: "Pakistan", china: "China", unknown: "Unknown" };

function productsSectionHtml(products) {
  return `
  <section aria-label="Products">
    <h2 class="section-title">Products Manage Karein</h2>
    <p class="section-sub">${products.length} products — price, stock aur publish yahan se badlein.</p>
    <div class="panel" style="margin-bottom:16px">
      <p class="p-label" style="margin-top:0">Naya Product (Manual)</p>
      <form id="add-form">
        <div class="form-grid">
          <div class="field"><label for="ap-sku">SKU *</label><input id="ap-sku" required placeholder="MKZ-..." /></div>
          <div class="field"><label for="ap-title">Title *</label><input id="ap-title" required /></div>
          <div class="field"><label for="ap-category">Category</label>
            <select id="ap-category">${CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join("")}<option>General</option></select></div>
          <div class="field"><label for="ap-price">Selling Price (Rs) *</label><input id="ap-price" type="number" min="1" required /></div>
          <div class="field"><label for="ap-cost">Cost Price (Rs)</label><input id="ap-cost" type="number" min="0" /></div>
          <div class="field"><label for="ap-compare">Compare At Price (Rs)</label><input id="ap-compare" type="number" min="0" /></div>
          <div class="field"><label for="ap-image">Image URL</label><input id="ap-image" type="url" placeholder="https://…" /></div>
        </div>
        <div class="field" style="margin-top:12px"><label for="ap-desc">Description</label><textarea id="ap-desc" rows="2"></textarea></div>
        <p class="error" id="add-error" hidden></p>
        <button type="submit" class="btn btn-solid btn-small">Product Add Karein</button>
      </form>
    </div>
    ${products.length === 0 ? `<div class="panel">Abhi koi product nahi hai. Upar se import karein ya manual add karein.</div>` : `
    <div class="panel"><div class="table-scroll">
      <table>
        <thead><tr><th>SKU</th><th>Title</th><th>Category</th><th>Cost</th><th>Price</th><th>Stock</th><th>Live</th><th>Actions</th></tr></thead>
        <tbody>
          ${products.map((p) => `
          <tr data-row="${p.id}">
            <td>${esc(p.sku)}</td>
            <td><input data-f="title" value="${esc(p.title)}" style="min-width:170px" /></td>
            <td><input data-f="category" value="${esc(p.category)}" style="min-width:130px" /></td>
            <td><input data-f="costPrice" type="number" min="0" value="${p.costPrice ?? ""}" style="width:100px" /></td>
            <td><input data-f="price" type="number" min="1" value="${p.price}" style="width:110px" /></td>
            <td>
              <select data-f="stockStatus">${Object.entries(STOCK_LABELS).map(([v, l]) => `<option value="${v}" ${p.stockStatus === v ? "selected" : ""}>${l}</option>`).join("")}</select>
              <select data-f="stockLocation">${Object.entries(LOCATION_LABELS).map(([v, l]) => `<option value="${v}" ${p.stockLocation === v ? "selected" : ""}>${l}</option>`).join("")}</select>
            </td>
            <td><input data-f="published" type="checkbox" ${p.published ? "checked" : ""} /></td>
            <td style="white-space:nowrap">
              <button type="button" class="btn btn-outline btn-small" data-save="${p.id}">Save</button>
              <button type="button" class="btn btn-outline btn-small btn-danger" data-del="${p.id}">Delete</button>
            </td>
          </tr>
          <tr><td></td><td colspan="7" style="border-bottom:1px solid var(--border)">
            <input data-desc="${p.id}" value="${esc(p.description)}" placeholder="Description" style="width:100%" />
          </td></tr>`).join("")}
        </tbody>
      </table>
    </div></div>`}
  </section>`;
}

function wireProducts() {
  document.getElementById("add-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = document.getElementById("add-error");
    const num = (id) => {
      const v = Number(document.getElementById(id).value);
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    try {
      await api("/api/products", {
        method: "POST",
        admin: true,
        body: {
          sku: document.getElementById("ap-sku").value,
          title: document.getElementById("ap-title").value,
          category: document.getElementById("ap-category").value,
          price: num("ap-price"),
          costPrice: num("ap-cost"),
          compareAtPrice: num("ap-compare"),
          imageUrl: document.getElementById("ap-image").value || undefined,
          description: document.getElementById("ap-desc").value,
        },
      });
      state.notice = "Product add ho gaya aur store par live hai.";
      await loadManage();
      await loadStore();
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
    }
  });

  views.manage.querySelectorAll("[data-save]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.save);
      const row = views.manage.querySelector(`[data-row="${id}"]`);
      const get = (f) => row.querySelector(`[data-f="${f}"]`);
      const numOrNull = (el) => {
        const v = Number(el.value);
        return el.value !== "" && Number.isFinite(v) ? v : null;
      };
      try {
        await api(`/api/products/${id}`, {
          method: "PUT",
          admin: true,
          body: {
            title: get("title").value,
            category: get("category").value,
            price: Number(get("price").value),
            costPrice: numOrNull(get("costPrice")),
            stockStatus: get("stockStatus").value,
            stockLocation: get("stockLocation").value,
            published: get("published").checked,
            description: views.manage.querySelector(`[data-desc="${id}"]`)?.value || "",
          },
        });
        state.notice = "Product update ho gaya.";
        await loadManage();
        await loadStore();
      } catch (error) {
        toast(error.message);
      }
    }),
  );
  views.manage.querySelectorAll("[data-del]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!confirm("Ye product delete kar dein?")) return;
      try {
        await api(`/api/products/${Number(btn.dataset.del)}`, { method: "DELETE", admin: true });
        state.notice = "Product delete ho gaya.";
        await loadManage();
        await loadStore();
      } catch (error) {
        toast(error.message);
      }
    }),
  );
}

const ORDER_STATUS_LABELS = {
  new: "Naya Order",
  placed_markaz: "Markaz Par Place Ho Gaya",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

function ordersSectionHtml() {
  const orders = state.orders;
  return `
  <section aria-label="Orders">
    <h2 class="section-title">Orders</h2>
    <p class="section-sub">Naya order aaye to us ka SKU dekh kar wahi order Markaz app mein place karein, phir status update kar dein.</p>
    ${orders.length === 0 ? `<div class="panel">Abhi koi order nahi aaya.</div>` : orders.map((o) => `
    <div class="order-card">
      <div class="order-head">
        <strong>Order #${o.id} · ${esc(o.customerName)} <span style="font-weight:400;color:var(--dim)">— ${esc(o.city)} · ${new Date(o.createdAt).toLocaleString()}</span></strong>
        <span class="pill">${esc(ORDER_STATUS_LABELS[o.status] || o.status)}</span>
      </div>
      <div class="order-items">
        ${o.items.map((i) => `${esc(i.title)} × ${i.qty} — SKU: <strong>${esc(i.sku)}</strong> (${rs(i.price)})`).join("<br />")}
        <br />Phone: ${esc(o.phone)} · Address: ${esc(o.address)}${o.notes ? `<br />Notes: ${esc(o.notes)}` : ""}
        <br />Subtotal ${rs(o.subtotal)} · Delivery ${o.deliveryFee === 0 ? "Free" : rs(o.deliveryFee)} · <strong>Total ${rs(o.total)} COD</strong>
      </div>
      <div style="margin-top:10px;display:flex;gap:8px;align-items:center">
        <label for="os-${o.id}" style="font-size:13.5px;font-weight:600">Status:</label>
        <select id="os-${o.id}" data-order-status="${o.id}">
          ${Object.entries(ORDER_STATUS_LABELS).map(([v, l]) => `<option value="${v}" ${o.status === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
      </div>
    </div>`).join("")}
  </section>`;
}

function wireOrders() {
  views.manage.querySelectorAll("[data-order-status]").forEach((sel) =>
    sel.addEventListener("change", async () => {
      try {
        await api(`/api/orders/${Number(sel.dataset.orderStatus)}/status`, {
          method: "PUT",
          admin: true,
          body: { status: sel.value },
        });
        state.notice = "Order status update ho gaya.";
        await loadManage();
      } catch (error) {
        toast(error.message);
      }
    }),
  );
}

function settingsSectionHtml(s) {
  return `
  <section aria-label="Settings">
    <h2 class="section-title">Delivery Settings</h2>
    <p class="section-sub">Delivery fee aur free-delivery ki had (Rs mein).</p>
    <div class="panel">
      <form id="settings-form">
        <div class="key-row">
          <div class="field" style="max-width:220px"><label for="set-fee">Delivery Fee (Rs)</label>
            <input id="set-fee" type="number" min="0" value="${s.deliveryFee}" required /></div>
          <div class="field" style="max-width:220px"><label for="set-free">Free Delivery Is Par (Rs)</label>
            <input id="set-free" type="number" min="0" value="${s.freeAbove}" required /></div>
          <button type="submit" class="btn btn-solid btn-small">Settings Save Karein</button>
        </div>
        <p class="error" id="settings-error" hidden></p>
      </form>
      <p style="color:var(--dim);font-size:13.5px;margin-bottom:0">Announcement bar ka free-delivery text in settings se match rakhne ke liye <code>public/index.html</code> mein bhi wohi rakam likhein.</p>
    </div>
  </section>`;
}

function wireSettings() {
  document.getElementById("settings-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = document.getElementById("settings-error");
    try {
      const saved = await api("/api/settings", {
        method: "PUT",
        admin: true,
        body: {
          deliveryFee: Number(document.getElementById("set-fee").value),
          freeAbove: Number(document.getElementById("set-free").value),
        },
      });
      state.settings = saved;
      state.notice = "Settings save ho gayi.";
      await loadManage();
      renderStore();
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
    }
  });
}

// ---------- Header wiring + init ----------

async function loadStore() {
  const data = await api("/api/store");
  state.products = data.products;
  state.settings = data.settings;
  renderStore();
}

function goCategory(cat) {
  state.category = cat;
  renderStore();
  showView("store");
  document.querySelector(".collection-head")?.scrollIntoView({ behavior: "smooth" });
}

document.querySelectorAll("[data-nav-cat]").forEach((b) =>
  b.addEventListener("click", () => goCategory(b.dataset.navCat)),
);
document.getElementById("logo-home").addEventListener("click", (e) => {
  e.preventDefault();
  state.category = "Sab";
  state.query = "";
  renderStore();
  showView("store");
});
document.getElementById("btn-cart").addEventListener("click", openCart);
document.getElementById("btn-account").addEventListener("click", async () => {
  showView("manage");
  if (!state.manage && state.adminKey) {
    try {
      await loadManage();
    } catch {
      renderManage();
    }
  } else if (!state.manage) {
    renderManage();
  }
});
const $searchBar = document.getElementById("search-bar");
const $headerSearch = document.getElementById("header-search");
document.getElementById("btn-search").addEventListener("click", () => {
  $searchBar.hidden = !$searchBar.hidden;
  if (!$searchBar.hidden) $headerSearch.focus();
});
document.getElementById("search-close").addEventListener("click", () => {
  $searchBar.hidden = true;
  state.query = "";
  $headerSearch.value = "";
  renderStore();
});
$headerSearch.addEventListener("input", (e) => {
  state.query = e.target.value;
  state.category = "Sab";
  renderStore();
  showView("store");
});
document.getElementById("newsletter-form").addEventListener("submit", (e) => {
  e.preventDefault();
  e.target.reset();
  toast("Shukriya! Aap newsletter ke liye subscribe ho gaye hain.");
});

saveCart();
loadStore().catch(() => {
  views.store.innerHTML = `<div class="page-width"><div class="empty"><h2>Store Load Nahi Ho Saka</h2><p>Server chal raha hai ya nahi, check karein (node server.js).</p></div></div>`;
});

# Sohrab Markaz Store — Standalone

Wohi store jo Muse ke andar bana tha, ab **standalone** code mein: kisi bhi
server/VPS/hosting par khud deploy karein. Koi npm package nahi, koi build
step nahi, koi alag database server nahi — sirf **Node.js 18+**.

Style: saaf white background wala modern minimal storefront (announcement bar,
saaf header with search/account/cart, bari hero image, saaf product grid,
alag product page, cart drawer, do-column checkout) — Sohrab branding ke sath
(black and white, Assistant font — Shopify Dawn jaisa saaf style). Kisi aur brand ka
naam ya logo istemal nahi hua.

## Chalana (local)

```bash
cd standalone
ADMIN_KEY=apna-strong-secret node server.js
# phir browser mein: http://localhost:3000
```

Port badalna ho to: `PORT=8080 ADMIN_KEY=... node server.js`

- **Store:** home page — products, search, category filter, product page, cart, COD checkout.
- **Manage:** header ke **account icon** se khulta hai. Admin Key wahi hai jo
  `ADMIN_KEY` mein diya. Default key `sohrab-admin` hai — **public deploy se
  pehle strong key lazmi set karein**, warna koi bhi Manage khol sakta hai.

## Deploy karna

Koi bhi tareeqa jo `node server.js` chala sake aur `data/` folder ko persistent
rakhe, kaam karega:

- **VPS (maslan Hetzner/Contabo/DigitalOcean):**
  ```bash
  # server par
  git clone <aap-ki-repo> sohrab && cd sohrab/standalone
  ADMIN_KEY=strong-secret PORT=3000 nohup node server.js &
  ```
  Lambi muddat ke liye `pm2` ya systemd service bana lein, aur domain ke peeche
  Nginx/Caddy reverse proxy (HTTPS ke liye Caddy sab se asan hai).
- **Render / Railway / Fly.io jaisi services:** start command `node server.js`,
  environment variable `ADMIN_KEY` set karein, aur `data/` ke liye persistent
  disk/volume lazmi lagayein (warna har restart par data ur jayega).

## Data

Sab data `data/db.json` mein hai (products, orders, settings). Backup = is
file ki copy. File kharab ho jaye to server khaali database se shuru ho jata
hai. Zyada scale chahiye to isi API shape par SQLite/Postgres laga sakte hain —
`server.js` mein data layer sirf `loadDb()`/`persist()` ke peeche hai.

## API (brief)

| Method | Route | Kis ke liye |
| --- | --- | --- |
| GET | `/api/store` | Public: live products (cost chhupa kar) + delivery settings |
| POST | `/api/orders` | Public: COD order place karna (prices server par dobara calculate hoti hain) |
| GET | `/api/manage` | Admin: sab products cost ke sath |
| POST | `/api/import` | Admin: Markaz CSV rows import (SKU par dedupe/update) |
| POST | `/api/products` | Admin: manual product add |
| PUT / DELETE | `/api/products/:id` | Admin: product edit/delete |
| GET | `/api/orders` | Admin: orders ki list |
| PUT | `/api/orders/:id/status` | Admin: order status (new / placed_markaz / delivered / cancelled) |
| PUT | `/api/settings` | Admin: delivery fee + free-above |

Admin routes par header lazmi hai: `x-admin-key: <ADMIN_KEY>`.

## Markaz workflow

1. Markaz app mein product **favourite** karein.
2. **Export to My Store** se **CSV** download karein (.xlsx support nahi hai).
3. Manage → file upload → preview → margin % (agar file mein sirf cost ho) → Import.
4. Dobara export import karne se SKU match par price/stock update ho jata hai.
5. Order aaye to Manage → Orders mein SKU dekh kar wahi order Markaz app mein
   place karein, phir status `placed_markaz` kar dein.

## Muse wale original se farq

- **Images:** original mein image server par copy (blob) hoti thi; standalone
  mein export file wali image URL direct render hoti hai.
- **Login:** original mein Muse ka owner sign-in tha; standalone mein
  `ADMIN_KEY` hai.
- **Database:** original mein SQLite (Drizzle) thi; standalone mein JSON file
  hai — zero setup ke liye. Schema ka shape dono mein aik jaisa rakha hai.
- **Style:** user ki hidayat par storefront ab saaf white minimal style mein
  hai (pehle wala navy hero design `../hatch-space-original/` mein mehfooz hai).

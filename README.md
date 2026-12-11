# YudaStation

Website streaming video/anime bergaya Bstation (bilibili.tv intl) dengan tampilan dark neo-purple glassmorphism, dibangun di atas library scraper `bilibili.mjs` yang kamu berikan.

## Struktur Folder

```
yudastation/
├── backend/                   # Opsi A: backend Node biasa (Railway/Render/Fly.io/VPS)
│   ├── server.js
│   ├── bilibili.mjs
│   └── package.json
├── netlify/functions/         # Opsi B: backend sebagai Netlify Functions
│   ├── api.js
│   ├── bilibili.mjs
│   └── package.json
├── netlify.toml                # Konfigurasi build & redirect untuk opsi B
└── frontend/
    ├── index.html             # Shell SPA
    ├── style.css              # Styling dark neo-purple glassmorphism
    └── app.js                 # Logic SPA: router hash-based, fetch ke API, render halaman
```

Dua pilihan backend ini isinya sama persis (dibungkus `bilibili.mjs` yang sama), cuma beda cara deploy-nya. Pilih salah satu sesuai kebutuhan.

## Fitur

- **Home** — Trending, Top Hits (ranking anime), dan Timeline/jadwal mingguan, tampil otomatis dari API.
- **Search** — Cari video, anime, atau creator, dengan filter tipe dan pagination (qid-based).
- **Watch** — Halaman nonton dengan video player (DASH video+audio terpisah), pilihan kualitas, info uploader, statistik, dan komentar.
- **Season/Episode** — Halaman detail anime + daftar episode, klik episode langsung ke player.
- Endpoint proxy stream (`/api/proxy`) opsional untuk membantu kompatibilitas header/CORS saat memutar video di browser.

Frontend tidak menyimpan data video/anime apa pun secara statis — semua judul, cover, dan metadata diambil langsung dari API backend saat halaman dibuka.

## Cara Menjalankan Lokal

```bash
cd backend
npm install
npm start
```

Lalu buka `http://localhost:3000` di browser. Backend otomatis menyajikan frontend juga (lewat `express.static`), jadi tidak perlu server terpisah untuk development.

Jika ingin menjalankan frontend secara terpisah (misalnya host di Netlify sementara backend di tempat lain), ubah baris berikut di `frontend/index.html`:

```html
<script>window.YUDASTATION_API_BASE = 'https://domain-backend-kamu.com/api';</script>
```

## Deploy

### Opsi A — Fly.io (Recommended, bisa pilih region Singapura)
File `Dockerfile` dan `fly.toml` sudah disiapkan di root folder `yudastation/`.

1. Install Fly CLI kalau belum ada: lihat https://fly.io/docs/flyctl/install/
2. Login: `fly auth login`
3. Dari dalam folder `yudastation/` (root, bukan `backend/`), jalankan:
   ```bash
   fly launch --no-deploy
   ```
   Saat ditanya, pilih "Yes, use this configuration" (fly.toml sudah ada), dan jangan buat database/Redis tambahan (tidak dibutuhkan).
4. Deploy:
   ```bash
   fly deploy
   ```
5. Setelah selesai, app akan tersedia di `https://<nama-app>.fly.dev`. Region sudah di-set ke Singapura (`sin`) di `fly.toml` — ganti nilai `primary_region` di sana kalau mau region lain.

Backend Fly.io ini juga langsung menyajikan frontend-nya (lewat `express.static`), jadi satu URL Fly.io itu sudah jadi website lengkap. Tidak perlu host frontend terpisah kecuali kamu mau.

Kelebihan opsi ini: ada endpoint `/api/stream` yang bisa proxy video besar dengan dukungan Range header (seeking), karena server Node biasa tidak punya batas waktu eksekusi seperti serverless function. Fly.io juga punya free allowance yang cukup untuk trafik kecil-menengah.

### Opsi A2 — VPS / Railway / Render (server Node biasa tanpa Docker)
Sama seperti Opsi A tapi tanpa Docker: cukup deploy folder `backend/` (butuh folder `frontend/` di sebelahnya, karena `server.js` mengaksesnya via `../frontend`). Jalankan `npm install && npm start`.

### Opsi B — Semuanya di Netlify (Functions + static hosting)
1. Push folder `yudastation/` ini (termasuk `netlify.toml`, `netlify/functions/`, dan `frontend/`) ke repo Git kamu.
2. Connect repo itu ke Netlify seperti proyek Netlify kamu yang lain, atau pakai Netlify CLI: `netlify deploy --prod` dari root folder `yudastation/`.
3. Netlify otomatis baca `netlify.toml`: `frontend/` di-serve sebagai static site, dan `netlify/functions/api.js` di-deploy sebagai function, dengan redirect `/api/*` → function tersebut.
4. Tidak perlu ubah `YUDASTATION_API_BASE` di `frontend/index.html` — defaultnya sudah `/api` (relatif), otomatis cocok karena frontend dan function ada di domain yang sama.

Catatan untuk opsi B: endpoint `/api/proxy` (gambar) tetap ada, tapi `/api/stream` (proxy video besar) sengaja tidak disediakan di versi Netlify Functions karena serverless function punya batas waktu eksekusi dan tidak ideal untuk streaming file besar. Frontend akan memutar video langsung dari URL CDN yang dikembalikan API. Kalau video gagal diputar karena browser menolak request tanpa referer, pertimbangkan pindah ke Opsi A.

### Opsi C — Frontend di Vercel, Backend di Fly.io (setup yang dipakai sekarang)
Ini kombinasi: frontend tetap di Vercel seperti sebelumnya, tapi backend API pindah ke Fly.io supaya bisa pilih region Singapura.

1. **Deploy backend ke Fly.io** — ikuti langkah-langkah di Opsi A di atas (`fly launch --no-deploy` lalu `fly deploy`, dari root folder `yudastation/`). Catat URL yang didapat, misalnya `https://yudastation.fly.dev`.
2. **Set URL backend di frontend** — edit `frontend/index.html`, cari baris:
   ```html
   <script>window.YUDASTATION_API_BASE = window.YUDASTATION_API_BASE || 'https://yudastation.fly.dev/api';</script>
   ```
   Ganti `https://yudastation.fly.dev` dengan URL Fly.io kamu yang sebenarnya (sudah diisi default di atas, tinggal cek sudah sesuai atau belum).
3. **Deploy frontend ke Vercel**:
   - Import repo ini di dashboard Vercel, ATAU jalankan `vercel --prod` dari root folder `yudastation/`.
   - `vercel.json` di root sudah mengatur supaya Vercel hanya meng-host folder `frontend/` sebagai static site (tidak perlu build step, tidak perlu serverless function lagi).
4. Pastikan CORS di backend Fly.io mengizinkan domain Vercel kamu (`server.js` sudah pakai `cors()` default yang mengizinkan semua origin, jadi harusnya langsung jalan).

Dengan setup ini, `/api/stream` (proxy video dengan Range header) tetap tersedia karena backend-nya Node biasa (bukan serverless), jadi lebih stabil untuk pemutaran video dibanding Opsi B.

## Soal Region-Lock

Beberapa video/anime akan menampilkan error `版权地区受限` (kode `10015001`) — ini artinya "dibatasi wilayah hak cipta", dikirim langsung oleh server Bilibili karena video tersebut memang tidak dilisensikan untuk ditayangkan dari lokasi server kamu. Ini bukan bug di kode, dan bukan sesuatu yang diakali dengan proxy/VPN pihak ketiga (itu melanggar ketentuan layanan Bilibili). Kalau target pengguna kamu ada di Indonesia/Asia Tenggara, pilih provider hosting yang punya opsi region Singapura (Railway, Render, Fly.io semua punya opsi ini) — itu wajar karena memang sesuai lokasi pengguna, bukan menyamarkan identitas server.

## Endpoint API

| Endpoint | Keterangan |
|---|---|
| `GET /api/home` | Gabungan trending + top hits + timeline |
| `GET /api/search?q=&type=&page=&pageSize=&qid=` | Pencarian video/anime/creator |
| `GET /api/suggest?q=` | Saran pencarian |
| `GET /api/video/:aid` | Detail video |
| `GET /api/playurl?aid=&epId=&quality=` | URL streaming DASH |
| `GET /api/subtitles/:aid` | Daftar subtitle |
| `GET /api/comments/:aid?page=&pageSize=&sort=` | Komentar |
| `GET /api/user/:mid` | Profil user |
| `GET /api/season/:seasonId` | Info anime/season |
| `GET /api/episodes/:seasonId` | Daftar episode |
| `GET /api/proxy?url=` | Proxy gambar cover/avatar (header referer/UA otomatis) |
| `GET /api/stream?url=` | Proxy video/audio dengan dukungan Range (hanya tersedia di Opsi A, backend Node biasa) |

## Batasan (bawaan dari `bilibili.mjs`)

- Tanpa login: kualitas tinggi (1080p/4K) dan episode Premium bisa tidak tersedia.
- Beberapa konten terbatas wilayah.
- URL stream video kedaluwarsa (`expireAt`) — ambil ulang `playurl` kalau video gagal diputar setelah lama idle.
- Video dan audio terpisah (format DASH); elemen `<video>` di frontend saat ini memutar `bestVideo` saja (tanpa audio digabung) karena menggabungkan dua track terpisah butuh MSE/hls.js tambahan. Kalau butuh audio+video tergabung otomatis di browser, beri tahu aku — bisa ditambah pakai Media Source Extensions.

## Pengembangan Lanjutan yang Bisa Ditambah

- Gabungkan video+audio otomatis di browser pakai MSE (saat ini audio terpisah tidak diputar bersamaan).
- Halaman daftar komentar dengan reply/pagination penuh.
- Riwayat tontonan & watchlist (perlu penyimpanan, misalnya localStorage atau database).
- Dark/Light mode toggle.

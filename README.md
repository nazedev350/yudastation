# YudaStation

Website streaming video/anime bergaya Bstation (bilibili.tv intl) dengan tampilan dark neo-purple glassmorphism, dibangun di atas library scraper `bilibili.mjs` yang kamu berikan.

## Struktur Folder

```
yudastation/
├── backend/
│   ├── server.js        # REST API (Express) yang membungkus bilibili.mjs
│   ├── bilibili.mjs     # Library scraper (yang kamu upload)
│   └── package.json
└── frontend/
    ├── index.html       # Shell SPA
    ├── style.css         # Styling dark neo-purple glassmorphism
    └── app.js            # Logic SPA: router hash-based, fetch ke API, render halaman
```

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

### Opsi A — Satu server (VPS / Railway / Render / Fly.io)
Backend sudah menyajikan frontend sekaligus, jadi cukup deploy folder `backend/` (yang juga butuh folder `frontend/` di sebelahnya, karena `server.js` mengaksesnya via `../frontend`). Jalankan `npm install && npm start`.

### Opsi B — Backend terpisah dari Frontend (seperti setup Netlify kamu yang lain)
1. Deploy `backend/` sebagai Node service (Railway, Render, Fly.io, atau VPS). Expose port lewat env `PORT`.
2. Deploy `frontend/` ke Netlify/Vercel sebagai static site.
3. Set `YUDASTATION_API_BASE` di `frontend/index.html` ke URL backend kamu, misalnya `https://yudastation-api.onrender.com/api`.
4. Pastikan CORS backend mengizinkan domain frontend (sudah pakai `cors()` default yang mengizinkan semua origin; persempit kalau mau lebih aman).

> Catatan: Netlify Functions bisa dipakai juga untuk backend (ubah `server.js` jadi serverless handler), tapi karena ada endpoint streaming/proxy yang butuh koneksi lama, Node server biasa (bukan serverless) lebih cocok.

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
| `GET /api/proxy?url=` | Proxy stream (header referer/UA otomatis) |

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

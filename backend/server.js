import express from 'express'
import cors from 'cors'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  search,
  suggest,
  video,
  playurl,
  subtitles,
  comments,
  user,
  trendingOgv,
  animeTop,
  animeTimeline,
  season,
  episodes,
  setLocale,
  getLocale,
  BilibiliError
} from './bilibili.mjs'

const app = express()
const PORT = process.env.PORT || 3000

app.use(cors())
app.use(express.json())

// Serve frontend statis (folder ../frontend) jika ada, supaya satu server bisa jalankan keduanya
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const frontendDir = path.join(__dirname, '..', 'frontend')
app.use(express.static(frontendDir))

// Helper untuk bungkus handler async supaya error tertangani rapi
function wrap(handler) {
  return async (req, res) => {
    try {
      const data = await handler(req, res)
      res.json({ ok: true, data })
    } catch (err) {
      if (err instanceof BilibiliError) {
        res.status(err.status && err.status >= 400 ? err.status : 502).json({
          ok: false,
          error: {
            name: err.name,
            message: err.message,
            code: err.code
          }
        })
      } else {
        console.error(err)
        res.status(500).json({ ok: false, error: { message: err.message || 'internal_error' } })
      }
    }
  }
}

// ----- Health -----
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'YudaStation API', locale: getLocale() }))

// ----- Locale -----
app.post('/api/locale', wrap(async (req) => {
  const { locale } = req.body || {}
  return { locale: setLocale(locale) }
}))

// ----- Home (gabungan trending + top hits + timeline, untuk halaman Home) -----
app.get('/api/home', wrap(async (req) => {
  const [trending, top, timeline] = await Promise.all([
    trendingOgv().catch(() => []),
    animeTop().catch(() => []),
    animeTimeline().catch(() => [])
  ])
  return { trending, top, timeline }
}))

app.get('/api/trending', wrap(async () => trendingOgv()))
app.get('/api/anime/top', wrap(async () => animeTop()))
app.get('/api/anime/timeline', wrap(async () => animeTimeline()))

// ----- Search -----
app.get('/api/search', wrap(async (req) => {
  const { q, type, page, pageSize, qid, sort, durationType } = req.query
  if (!q) throw new BilibiliError('query (q) is required', { code: 'no_keyword' })
  return search(q, {
    type: type || 'video',
    page: page ? Number(page) : 1,
    pageSize: pageSize ? Number(pageSize) : 20,
    qid,
    sort: sort ? Number(sort) : 0,
    durationType: durationType ? Number(durationType) : 0
  })
}))

app.get('/api/suggest', wrap(async (req) => {
  const { q } = req.query
  if (!q) throw new BilibiliError('query (q) is required', { code: 'no_keyword' })
  return suggest(q)
}))

// ----- Video detail -----
app.get('/api/video/:aid', wrap(async (req) => video(req.params.aid)))

// ----- Streaming URL -----
app.get('/api/playurl', wrap(async (req) => {
  const { aid, epId, cid, quality } = req.query
  return playurl(aid || null, {
    quality: quality ? Number(quality) : 64,
    cid,
    epId
  })
}))

// ----- Subtitles -----
app.get('/api/subtitles/:aid', wrap(async (req) => subtitles(req.params.aid)))

// ----- Comments -----
app.get('/api/comments/:aid', wrap(async (req) => {
  const { page, pageSize, sort } = req.query
  return comments(req.params.aid, {
    page: page ? Number(page) : 1,
    pageSize: pageSize ? Number(pageSize) : 20,
    sort: sort === 'recent' ? 'recent' : 'best'
  })
}))

// ----- User -----
app.get('/api/user/:mid', wrap(async (req) => user(req.params.mid)))

// ----- Season & Episodes -----
app.get('/api/season/:seasonId', wrap(async (req) => season(req.params.seasonId)))
app.get('/api/episodes/:seasonId', wrap(async (req) => episodes(req.params.seasonId)))

const UPSTREAM_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  referer: 'https://www.bilibili.tv/',
  'accept-language': 'en-US,en;q=0.9'
}

// ----- Proxy gambar (cover/avatar) -----
// CDN Bilibili (pic.bstarstatic.com dkk) memblokir request tanpa referer bilibili.tv (hotlink protection),
// jadi gambar di-fetch di server (yang punya referer benar) lalu diteruskan sebagai buffer biasa.
// Dibuat simpel (bukan stream manual) supaya kompatibel dengan platform serverless seperti Vercel.
app.get('/api/proxy', async (req, res) => {
  const { url } = req.query
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ ok: false, error: { message: 'url is required' } })
  }
  let target
  try {
    target = new URL(url)
  } catch {
    return res.status(400).json({ ok: false, error: { message: 'url tidak valid' } })
  }
  // Batasi hanya ke domain Bilibili untuk mencegah proxy disalahgunakan jadi open proxy
  const allowedHosts = /(^|\.)bstarstatic\.com$|(^|\.)bilibili\.tv$|(^|\.)biliintl\.com$|(^|\.)akamaized\.net$|(^|\.)hdslb\.com$/i
  if (!allowedHosts.test(target.hostname)) {
    return res.status(403).json({ ok: false, error: { message: 'host tidak diizinkan' } })
  }
  try {
    const upstream = await fetch(target, { headers: UPSTREAM_HEADERS })
    if (!upstream.ok) {
      return res.status(upstream.status).json({ ok: false, error: { message: `upstream HTTP ${upstream.status}` } })
    }
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.status(200).send(buf)
  } catch (err) {
    res.status(502).json({ ok: false, error: { message: err.message } })
  }
})

// ----- Proxy stream video/audio (DASH) -----
// Mendukung Range header supaya seeking video jalan. Dipakai sebagai sumber <video> alternatif
// kalau URL CDN langsung gagal diputar karena referer check di browser.
app.get('/api/stream', async (req, res) => {
  const { url } = req.query
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ ok: false, error: { message: 'url is required' } })
  }
  let target
  try {
    target = new URL(url)
  } catch {
    return res.status(400).json({ ok: false, error: { message: 'url tidak valid' } })
  }
  const allowedHosts = /(^|\.)bstarstatic\.com$|(^|\.)bilibili\.tv$|(^|\.)biliintl\.com$|(^|\.)akamaized\.net$|(^|\.)hdslb\.com$/i
  if (!allowedHosts.test(target.hostname)) {
    return res.status(403).json({ ok: false, error: { message: 'host tidak diizinkan' } })
  }
  try {
    const headers = { ...UPSTREAM_HEADERS }
    if (req.headers.range) headers.range = req.headers.range
    const upstream = await fetch(target, { headers })
    res.status(upstream.status)
    for (const [key, value] of upstream.headers.entries()) {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, value)
      }
    }
    if (!upstream.body) return res.end()
    const reader = upstream.body.getReader()
    const pump = async () => {
      const { done, value } = await reader.read()
      if (done) return res.end()
      res.write(Buffer.from(value))
      return pump()
    }
    await pump()
  } catch (err) {
    if (!res.headersSent) res.status(502).json({ ok: false, error: { message: err.message } })
    else res.end()
  }
})

// Fallback: route non-API dikembalikan ke index.html (SPA pakai hash routing jadi ini jarang kepakai,
// tapi berguna untuk refresh langsung di root atau deep link lain)
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'))
})

// Fallback 404 untuk API yang tidak dikenal
app.use((req, res) => res.status(404).json({ ok: false, error: { message: 'not_found' } }))

app.listen(PORT, () => {
  console.log(`YudaStation API berjalan di http://localhost:${PORT}`)
})

import serverless from 'serverless-http'
import express from 'express'
import cors from 'cors'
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

app.use(cors())
app.use(express.json())

function wrap(handler) {
  return async (req, res) => {
    try {
      const data = await handler(req, res)
      res.json({ ok: true, data })
    } catch (err) {
      if (err instanceof BilibiliError) {
        res.status(err.status && err.status >= 400 ? err.status : 502).json({
          ok: false,
          error: { name: err.name, message: err.message, code: err.code }
        })
      } else {
        console.error(err)
        res.status(500).json({ ok: false, error: { message: err.message || 'internal_error' } })
      }
    }
  }
}

const UPSTREAM_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  referer: 'https://www.bilibili.tv/',
  'accept-language': 'en-US,en;q=0.9'
}
const ALLOWED_HOSTS = /(^|\.)bstarstatic\.com$|(^|\.)bilibili\.tv$|(^|\.)biliintl\.com$|(^|\.)akamaized\.net$|(^|\.)hdslb\.com$/i

app.get('/health', (req, res) => res.json({ ok: true, service: 'YudaStation API', locale: getLocale() }))

app.post('/locale', wrap(async (req) => ({ locale: setLocale(req.body?.locale) })))

app.get('/home', wrap(async () => {
  const [trending, top, timeline] = await Promise.all([
    trendingOgv().catch(() => []),
    animeTop().catch(() => []),
    animeTimeline().catch(() => [])
  ])
  return { trending, top, timeline }
}))

app.get('/trending', wrap(async () => trendingOgv()))
app.get('/anime/top', wrap(async () => animeTop()))
app.get('/anime/timeline', wrap(async () => animeTimeline()))

app.get('/search', wrap(async (req) => {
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

app.get('/suggest', wrap(async (req) => {
  const { q } = req.query
  if (!q) throw new BilibiliError('query (q) is required', { code: 'no_keyword' })
  return suggest(q)
}))

app.get('/video/:aid', wrap(async (req) => video(req.params.aid)))

app.get('/playurl', wrap(async (req) => {
  const { aid, epId, cid, quality } = req.query
  return playurl(aid || null, { quality: quality ? Number(quality) : 64, cid, epId })
}))

app.get('/subtitles/:aid', wrap(async (req) => subtitles(req.params.aid)))

app.get('/comments/:aid', wrap(async (req) => {
  const { page, pageSize, sort } = req.query
  return comments(req.params.aid, {
    page: page ? Number(page) : 1,
    pageSize: pageSize ? Number(pageSize) : 20,
    sort: sort === 'recent' ? 'recent' : 'best'
  })
}))

app.get('/user/:mid', wrap(async (req) => user(req.params.mid)))
app.get('/season/:seasonId', wrap(async (req) => season(req.params.seasonId)))
app.get('/episodes/:seasonId', wrap(async (req) => episodes(req.params.seasonId)))

// Proxy gambar (cover/avatar) - buffer biasa, kompatibel dengan serverless function
app.get('/proxy', async (req, res) => {
  const { url } = req.query
  if (!url || typeof url !== 'string') return res.status(400).json({ ok: false, error: { message: 'url is required' } })
  let target
  try { target = new URL(url) } catch { return res.status(400).json({ ok: false, error: { message: 'url tidak valid' } }) }
  if (!ALLOWED_HOSTS.test(target.hostname)) return res.status(403).json({ ok: false, error: { message: 'host tidak diizinkan' } })
  try {
    const upstream = await fetch(target, { headers: UPSTREAM_HEADERS })
    if (!upstream.ok) return res.status(upstream.status).json({ ok: false, error: { message: `upstream HTTP ${upstream.status}` } })
    const buf = Buffer.from(await upstream.arrayBuffer())
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.status(200).send(buf)
  } catch (err) {
    res.status(502).json({ ok: false, error: { message: err.message } })
  }
})

// Catatan: endpoint /api/stream (proxy video besar dengan Range header) sengaja TIDAK
// disediakan di versi Netlify Functions, karena serverless function punya batas waktu eksekusi
// dan ukuran payload yang tidak cocok untuk streaming file video/audio besar. Di versi
// Netlify ini, frontend memutar langsung dari URL CDN yang dikembalikan bilibili.mjs.
// Kalau video gagal diputar karena referer-block, pertimbangkan pakai backend Node biasa
// (folder ../backend) yang menyediakan /api/stream dengan dukungan penuh.

app.use((req, res) => res.status(404).json({ ok: false, error: { message: 'not_found' } }))

export const handler = serverless(app)

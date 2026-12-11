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

// ----- Proxy stream (opsional: supaya video bisa diputar tanpa masalah referer/CORS di browser) -----
app.get('/api/proxy', async (req, res) => {
  const { url } = req.query
  if (!url) return res.status(400).json({ ok: false, error: { message: 'url is required' } })
  try {
    const upstream = await fetch(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        referer: 'https://www.bilibili.tv/',
        range: req.headers.range || ''
      }
    })
    res.status(upstream.status)
    upstream.headers.forEach((value, key) => {
      if (!['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) {
        res.setHeader(key, value)
      }
    })
    if (upstream.body) {
      const reader = upstream.body.getReader()
      const pump = async () => {
        const { done, value } = await reader.read()
        if (done) return res.end()
        res.write(Buffer.from(value))
        return pump()
      }
      await pump()
    } else {
      res.end()
    }
  } catch (err) {
    res.status(502).json({ ok: false, error: { message: err.message } })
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

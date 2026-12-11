// YudaStation front-end logic
// Semua konten (judul, cover, data video) diambil langsung dari API backend secara dinamis.

const API_BASE = window.YUDASTATION_API_BASE || '/api'

const el = (sel, root = document) => root.querySelector(sel)
const elAll = (sel, root = document) => Array.from(root.querySelectorAll(sel))

const app = el('#app')
const navLinks = elAll('.nav-link')
const searchInput = el('#search-input')
const searchForm = el('#search-form')

function escapeHtml(str) {
  if (str === null || str === undefined) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function api(path) {
  const res = await fetch(`${API_BASE}${path}`)
  const json = await res.json()
  if (!json.ok) {
    const err = new Error(json.error?.message || 'Terjadi kesalahan')
    err.code = json.error?.code
    throw err
  }
  return json.data
}

// Gambar cover/avatar dari CDN Bilibili sering memblokir hotlink (butuh referer bilibili.tv),
// jadi dialihkan lewat proxy backend supaya header referer-nya benar.
function imgSrc(url) {
  if (!url) return ''
  return `${API_BASE}/proxy?url=${encodeURIComponent(url)}`
}

// URL CDN video/audio kadang juga menolak request langsung dari browser (butuh referer),
// jadi dialihkan lewat endpoint stream backend yang mendukung Range header (untuk seeking).
function streamSrc(url) {
  if (!url) return ''
  return `${API_BASE}/stream?url=${encodeURIComponent(url)}`
}

// Terjemahkan kode error umum dari bilibili.mjs ke pesan yang lebih jelas untuk pengguna
function friendlyError(err) {
  const code = err?.code
  if (code === 10015001 || /地区受限|region/i.test(err?.message || '')) {
    return 'Video ini dibatasi untuk wilayah tempat server kamu berada (pembatasan hak siar dari penyedia konten). Coba video lain, atau host backend di region yang didukung.'
  }
  if (code === -404) return 'Video tidak ditemukan atau sudah dihapus.'
  if (code === 'network_error') return 'Gagal terhubung ke server sumber video. Coba lagi beberapa saat.'
  return err?.message || 'Terjadi kesalahan'
}

function stateLoading(label = 'Memuat...') {
  return `<div class="state-box"><div class="spinner"></div><p>${escapeHtml(label)}</p></div>`
}

function stateError(message, retryFn) {
  const id = 'retry-' + Math.random().toString(36).slice(2)
  setTimeout(() => {
    const btn = document.getElementById(id)
    if (btn && retryFn) btn.addEventListener('click', retryFn)
  }, 0)
  return `<div class="state-box">
    <p>⚠️ ${escapeHtml(message)}</p>
    ${retryFn ? `<button id="${id}" class="btn btn-ghost">Coba lagi</button>` : ''}
  </div>`
}

function stateEmpty(message = 'Tidak ada hasil.') {
  return `<div class="state-box"><p>${escapeHtml(message)}</p></div>`
}

function cardHtml(item) {
  const link = item.aid
    ? `#/watch?aid=${encodeURIComponent(item.aid)}`
    : item.seasonId
      ? `#/season?id=${encodeURIComponent(item.seasonId)}`
      : '#'
  const isVideo = !item.seasonId && item.aid
  return `
  <a class="card ${isVideo ? 'video-card' : ''}" href="${link}">
    <div class="card-thumb">
      <img loading="lazy" src="${imgSrc(item.cover)}" alt="${escapeHtml(item.title || '')}" onerror="this.style.opacity=0">
      ${item.duration ? `<span class="duration">${escapeHtml(item.duration)}</span>` : ''}
    </div>
    <div class="card-body">
      <div class="card-title">${escapeHtml(item.title || 'Tanpa judul')}</div>
      <div class="card-meta">${escapeHtml(item.view || item.author?.name || '')}</div>
    </div>
  </a>`
}

function cardSkeleton(n = 6) {
  return Array.from({ length: n }).map(() => `
    <div class="card">
      <div class="card-thumb skel"></div>
      <div class="card-body">
        <div class="skel" style="height:14px;border-radius:6px;"></div>
        <div class="skel" style="height:10px;width:60%;border-radius:6px;"></div>
      </div>
    </div>`).join('')
}

// ---------------- ROUTER ----------------
const routes = {
  '/': renderHome,
  '/search': renderSearch,
  '/watch': renderWatch,
  '/season': renderSeason
}

function parseHash() {
  const hash = window.location.hash.replace(/^#/, '') || '/'
  const [path, queryStr] = hash.split('?')
  const params = new URLSearchParams(queryStr || '')
  return { path: path || '/', params }
}

async function router() {
  const { path, params } = parseHash()
  navLinks.forEach(a => a.classList.toggle('active', a.dataset.path === path))
  const render = routes[path] || renderNotFound
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' })
  await render(params)
}

window.addEventListener('hashchange', router)

// ---------------- HOME ----------------
async function renderHome() {
  app.innerHTML = `
    <div id="hero-slot"></div>
    <div class="section-head"><div><span class="eyebrow">Trending</span><h2>Lagi Rame Ditonton</h2></div></div>
    <div id="trending-slot" class="row-scroll">${cardSkeleton(6)}</div>

    <div class="section-head"><div><span class="eyebrow">Top Hits</span><h2>Ranking Anime</h2></div></div>
    <div id="top-slot" class="row-scroll">${cardSkeleton(6)}</div>

    <div class="section-head"><div><span class="eyebrow">Jadwal</span><h2>Timeline Mingguan</h2></div></div>
    <div id="timeline-slot"></div>
  `

  try {
    const data = await api('/home')
    renderHeroFromList(data.trending)
    renderRow('#trending-slot', data.trending)
    renderRow('#top-slot', data.top)
    renderTimeline('#timeline-slot', data.timeline)
  } catch (err) {
    el('#trending-slot').innerHTML = stateError(friendlyError(err), renderHome)
    el('#top-slot').innerHTML = ''
    el('#timeline-slot').innerHTML = ''
  }
}

function renderHeroFromList(list) {
  const slot = el('#hero-slot')
  if (!slot) return
  const pick = (list || []).find(i => i.cover) || null
  if (!pick) { slot.innerHTML = ''; return }
  const link = pick.aid ? `#/watch?aid=${encodeURIComponent(pick.aid)}` : (pick.seasonId ? `#/season?id=${encodeURIComponent(pick.seasonId)}` : '#')
  slot.innerHTML = `
    <div class="hero">
      <img class="hero-bg" src="${imgSrc(pick.cover)}" alt="">
      <div class="hero-overlay"></div>
      <div class="hero-content">
        <span class="hero-tag">🔥 Sedang Trending</span>
        <h1 class="hero-title">${escapeHtml(pick.title || '')}</h1>
        <p class="hero-desc">${escapeHtml(pick.view || '')}</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="${link}">▶ Tonton Sekarang</a>
          <a class="btn btn-ghost" href="#/search">Jelajahi</a>
        </div>
      </div>
    </div>`
}

function renderRow(selector, list) {
  const slot = el(selector)
  if (!slot) return
  if (!list || list.length === 0) { slot.innerHTML = stateEmpty(); return }
  slot.innerHTML = list.map(cardHtml).join('')
}

function renderTimeline(selector, days) {
  const slot = el(selector)
  if (!slot) return
  if (!days || days.length === 0) { slot.innerHTML = stateEmpty(); return }
  slot.innerHTML = days.map(day => `
    <div style="margin-bottom:20px;">
      <h3 style="font-size:0.95rem;margin-bottom:10px;color:${day.isToday ? 'var(--accent-2)' : 'var(--text)'}">
        ${escapeHtml(day.dayName || '')} ${day.isToday ? '• Hari ini' : ''}
      </h3>
      <div class="row-scroll">${(day.cards || []).map(cardHtml).join('') || stateEmpty('Tidak ada jadwal')}</div>
    </div>
  `).join('')
}

// ---------------- SEARCH ----------------
async function renderSearch(params) {
  const q = params.get('q') || ''
  const type = params.get('type') || 'video'
  const page = Number(params.get('page') || 1)
  searchInput.value = q

  app.innerHTML = `
    <div class="section-head"><div><span class="eyebrow">Pencarian</span><h2>${q ? `Hasil untuk "${escapeHtml(q)}"` : 'Cari Video, Anime, atau Creator'}</h2></div></div>
    <div class="filter-bar">
      <button class="chip ${type === 'video' ? 'active' : ''}" data-type="video">Video</button>
      <button class="chip ${type === 'anime' ? 'active' : ''}" data-type="anime">Anime</button>
      <button class="chip ${type === 'creator' ? 'active' : ''}" data-type="creator">Creator</button>
    </div>
    <div id="search-slot">${q ? stateLoading('Mencari...') : stateEmpty('Ketik sesuatu di kotak pencarian di atas.')}</div>
    <div id="search-pager" style="display:flex;justify-content:center;gap:10px;margin-top:24px;"></div>
  `

  elAll('.chip', app).forEach(chip => {
    chip.addEventListener('click', () => {
      window.location.hash = `#/search?q=${encodeURIComponent(q)}&type=${chip.dataset.type}`
    })
  })

  if (!q) return

  try {
    const data = await api(`/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}&page=${page}`)
    const slot = el('#search-slot')
    if (!data.items || data.items.length === 0) {
      slot.innerHTML = stateEmpty('Tidak ditemukan hasil yang cocok.')
      return
    }
    if (type === 'creator') {
      slot.innerHTML = `<div class="grid">${data.items.map(creatorCardHtml).join('')}</div>`
    } else {
      slot.innerHTML = `<div class="result-list">${data.items.map(resultItemHtml).join('')}</div>`
    }
    el('#search-pager').innerHTML = `
      ${page > 1 ? `<button class="btn btn-ghost" id="prev-page">← Sebelumnya</button>` : ''}
      ${data.hasNext ? `<button class="btn btn-ghost" id="next-page">Berikutnya →</button>` : ''}
    `
    const nextBtn = el('#next-page')
    if (nextBtn) nextBtn.addEventListener('click', () => {
      window.location.hash = `#/search?q=${encodeURIComponent(q)}&type=${type}&page=${page + 1}${data.qid ? `&qid=${data.qid}` : ''}`
    })
    const prevBtn = el('#prev-page')
    if (prevBtn) prevBtn.addEventListener('click', () => {
      window.location.hash = `#/search?q=${encodeURIComponent(q)}&type=${type}&page=${page - 1}`
    })
  } catch (err) {
    el('#search-slot').innerHTML = stateError(friendlyError(err), () => renderSearch(params))
  }
}

function resultItemHtml(item) {
  const link = item.aid
    ? `#/watch?aid=${encodeURIComponent(item.aid)}`
    : item.seasonId
      ? `#/season?id=${encodeURIComponent(item.seasonId)}`
      : '#'
  return `
  <a class="result-item" href="${link}">
    <div class="thumb"><img loading="lazy" src="${imgSrc(item.cover)}" alt="" onerror="this.style.opacity=0"></div>
    <div class="info">
      <h3>${escapeHtml(item.title || 'Tanpa judul')}</h3>
      <div class="meta">${escapeHtml(item.view || '')} ${item.duration ? '• ' + escapeHtml(item.duration) : ''}</div>
      <div class="meta">${escapeHtml(item.author?.name || '')}</div>
    </div>
  </a>`
}

function creatorCardHtml(item) {
  return `
  <a class="card" href="#/search?q=${encodeURIComponent(item.name || '')}&type=video">
    <div class="card-thumb" style="aspect-ratio:1/1;">
      <img loading="lazy" src="${imgSrc(item.avatar)}" alt="" onerror="this.style.opacity=0">
    </div>
    <div class="card-body">
      <div class="card-title">${escapeHtml(item.name || '')}</div>
      <div class="card-meta">${escapeHtml(item.fans || '')} fans</div>
    </div>
  </a>`
}

// ---------------- WATCH ----------------
async function renderWatch(params) {
  const aid = params.get('aid')
  const epId = params.get('epId')
  if (!aid && !epId) { app.innerHTML = stateEmpty('Video tidak ditemukan.'); return }

  app.innerHTML = `
    <div class="watch-layout">
      <div>
        <div id="player-slot" class="player-wrap">
          <div class="state-box" style="height:100%;justify-content:center;"><div class="spinner"></div><p>Menyiapkan video...</p></div>
        </div>
        <div id="quality-slot" class="quality-bar"></div>
        <div id="meta-slot"></div>
        <div id="comments-slot"></div>
      </div>
      <div class="side-panel">
        <h3>Rekomendasi</h3>
        <div id="related-slot">${cardSkeleton(4)}</div>
      </div>
    </div>
  `

  try {
    const [playData] = await Promise.all([
      api(`/playurl?${aid ? `aid=${encodeURIComponent(aid)}` : ''}${epId ? `&epId=${encodeURIComponent(epId)}` : ''}`)
    ])
    renderPlayer(playData)

    if (aid) {
      try {
        const v = await api(`/video/${encodeURIComponent(aid)}`)
        renderVideoMeta(v)
      } catch (e) {
        el('#meta-slot').innerHTML = stateError('Detail video tidak tersedia: ' + e.message)
      }
      try {
        const c = await api(`/comments/${encodeURIComponent(aid)}?pageSize=10`)
        renderComments(c)
      } catch (e) {
        el('#comments-slot').innerHTML = ''
      }
      try {
        const data = await api(`/search?q=${encodeURIComponent('anime')}&pageSize=4`)
        renderRow('#related-slot', data.items)
      } catch { /* abaikan rekomendasi jika gagal */ }
    } else {
      el('#meta-slot').innerHTML = ''
      el('#related-slot').innerHTML = stateEmpty('—')
    }
  } catch (err) {
    el('#player-slot').innerHTML = stateError(friendlyError(err), () => renderWatch(params))
  }
}

function renderPlayer(playData) {
  const slot = el('#player-slot')
  const src = playData.bestVideo?.url
  if (!src) {
    slot.innerHTML = stateError('Tidak ada sumber video yang tersedia untuk kualitas ini.')
    return
  }
  slot.innerHTML = `<video id="main-video" controls autoplay playsinline src="${escapeHtml(streamSrc(src))}"></video>`

  const video = el('#main-video')
  video.addEventListener('error', () => {
    slot.innerHTML = stateError('Browser gagal memutar stream video ini (bisa karena pembatasan wilayah atau URL kedaluwarsa).', () => renderWatch(parseHash().params))
  })

  const qSlot = el('#quality-slot')
  const qualities = (playData.videos || []).filter(v => v.url)
  if (qualities.length > 1) {
    qSlot.innerHTML = qualities.map(v => `
      <button class="chip ${v.quality === playData.bestVideo.quality ? 'active' : ''}" data-url="${escapeHtml(v.url)}">${escapeHtml(v.qualityName || v.quality)}</button>
    `).join('')
    elAll('.chip', qSlot).forEach(btn => {
      btn.addEventListener('click', () => {
        const vid = el('#main-video')
        const t = vid ? vid.currentTime : 0
        vid.src = streamSrc(btn.dataset.url)
        vid.currentTime = t
        vid.play()
        elAll('.chip', qSlot).forEach(b => b.classList.remove('active'))
        btn.classList.add('active')
      })
    })
  }
}

function renderVideoMeta(v) {
  el('#meta-slot').innerHTML = `
    <h1 class="watch-title">${escapeHtml(v.title || '')}</h1>
    <div class="watch-stats">
      <span>👁 ${escapeHtml(v.stats?.views || '-')}</span>
      <span>👍 ${escapeHtml(v.stats?.likes || '-')}</span>
      <span>📅 ${escapeHtml(v.pubDate || '')}</span>
    </div>
    ${v.uploader?.name ? `
    <div class="uploader-row">
      <img src="${imgSrc(v.uploader.avatar)}" alt="" onerror="this.style.opacity=0">
      <div>
        <div class="name">${escapeHtml(v.uploader.name)}</div>
        <div class="fans">${escapeHtml(v.stats?.followers || '')}</div>
      </div>
    </div>` : ''}
    ${v.description ? `<p style="margin-bottom:18px;">${escapeHtml(v.description)}</p>` : ''}
  `
}

function renderComments(c) {
  if (!c.replies || c.replies.length === 0) { el('#comments-slot').innerHTML = ''; return }
  el('#comments-slot').innerHTML = `
    <div class="section-head"><h2 style="font-size:1.05rem;">💬 Komentar (${escapeHtml(c.totalText || c.total || 0)})</h2></div>
    <div class="comment-list">
      ${c.replies.map(r => `
        <div class="comment-item">
          <img src="${imgSrc(r.member?.avatar)}" alt="" onerror="this.style.opacity=0">
          <div>
            <div class="c-name">${escapeHtml(r.member?.name || 'Anonim')}</div>
            <div class="c-msg">${escapeHtml(r.message || '')}</div>
            <div class="c-meta">${escapeHtml(r.time || '')} · 👍 ${r.likeCount || 0}</div>
          </div>
        </div>
      `).join('')}
    </div>
  `
}

// ---------------- SEASON (anime) ----------------
async function renderSeason(params) {
  const seasonId = params.get('id')
  if (!seasonId) { app.innerHTML = stateEmpty('Season tidak ditemukan.'); return }

  app.innerHTML = `
    <div id="season-hero">${stateLoading('Memuat info season...')}</div>
    <div class="section-head"><h2>Daftar Episode</h2></div>
    <div id="episode-slot">${stateLoading()}</div>
  `

  try {
    const s = await api(`/season/${encodeURIComponent(seasonId)}`)
    el('#season-hero').innerHTML = `
      <div class="hero" style="min-height:260px;">
        <img class="hero-bg" src="${imgSrc(s.cover)}" alt="">
        <div class="hero-overlay"></div>
        <div class="hero-content">
          <span class="hero-tag">${escapeHtml(s.payPolicy || 'Free')}</span>
          <h1 class="hero-title">${escapeHtml(s.title || '')}</h1>
          <p class="hero-desc">${escapeHtml(s.description || s.episodesText || '')}</p>
        </div>
      </div>
    `
  } catch (err) {
    el('#season-hero').innerHTML = stateError(friendlyError(err))
  }

  try {
    const sections = await api(`/episodes/${encodeURIComponent(seasonId)}`)
    const slot = el('#episode-slot')
    if (!sections || sections.length === 0) { slot.innerHTML = stateEmpty(); return }
    slot.innerHTML = sections.map(sec => `
      <div style="margin-bottom:16px;">
        ${sec.title ? `<h3 style="font-size:0.9rem;margin-bottom:8px;color:var(--text-dim);">${escapeHtml(sec.title)}</h3>` : ''}
        <div class="episode-list">
          ${sec.episodes.map(ep => `
            <a class="episode-item" href="#/watch?epId=${encodeURIComponent(ep.episodeId)}">
              <span class="ep-num">${escapeHtml(ep.title || '')}</span>
              <span style="flex:1;">${ep.premium ? '🔒 Premium' : 'Gratis'}</span>
            </a>
          `).join('')}
        </div>
      </div>
    `).join('')
  } catch (err) {
    el('#episode-slot').innerHTML = stateError(friendlyError(err))
  }
}

function renderNotFound() {
  app.innerHTML = stateEmpty('Halaman tidak ditemukan.')
}

// ---------------- SEARCH FORM ----------------
searchForm.addEventListener('submit', (e) => {
  e.preventDefault()
  const q = searchInput.value.trim()
  if (!q) return
  window.location.hash = `#/search?q=${encodeURIComponent(q)}`
})

// mobile nav toggle
const navToggle = el('#nav-toggle')
const navLinksWrap = el('.nav-links')
if (navToggle) {
  navToggle.addEventListener('click', () => {
    navLinksWrap.style.display = navLinksWrap.style.display === 'flex' ? 'none' : 'flex'
  })
}

router()

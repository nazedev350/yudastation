import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const API = 'https://api.bilibili.tv'
const GATEWAY = '/intl/gateway/web/v2'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const REFERER = 'https://www.bilibili.tv/'

class BilibiliError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'BilibiliError'
    this.code = details.code
    this.status = details.status
    this.url = details.url
    this.body = details.body
  }
}

let locale = 'en_US'

export function setLocale(value) {
  if (!value || typeof value !== 'string') {
    throw new BilibiliError('locale must be a non-empty string', { code: 'invalid_locale' })
  }
  locale = value
  return locale
}

export const getLocale = () => locale

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function buildUrl(path, params, prefix) {
  const url = new URL(API + prefix + path)
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    url.searchParams.set(key, String(value))
  }
  url.searchParams.set('s_locale', locale)
  url.searchParams.set('platform', 'web')
  return url
}

async function request(path, params = {}, options = {}) {
  const { prefix = GATEWAY, timeout = 30000, retries = 2 } = options
  const url = buildUrl(path, params, prefix)
  let lastError = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          referer: REFERER,
          'accept-language': 'en-US,en;q=0.9'
        },
        signal: AbortSignal.timeout(timeout)
      })
      if (res.status === 429 || res.status >= 500) {
        lastError = new BilibiliError(`HTTP ${res.status}`, { code: res.status, status: res.status, url: url.href })
        if (attempt < retries) {
          await sleep(400 * (attempt + 1))
          continue
        }
        throw lastError
      }
      const text = await res.text()
      let body = text
      try { body = JSON.parse(text) } catch {}
      if (!res.ok) {
        throw new BilibiliError(`HTTP ${res.status}`, { code: res.status, status: res.status, url: url.href, body })
      }
      if (!body || typeof body !== 'object' || Number(body.code) !== 0) {
        throw new BilibiliError(body?.message || 'request failed', {
          code: body?.code ?? 'invalid_response',
          status: res.status,
          url: url.href,
          body
        })
      }
      return body.data
    } catch (error) {
      if (error instanceof BilibiliError) throw error
      lastError = new BilibiliError(error.message || 'network error', { code: 'network_error', url: url.href })
      if (attempt < retries) {
        await sleep(400 * (attempt + 1))
        continue
      }
      throw lastError
    }
  }
  throw lastError
}

function watchUrl(aid) {
  return aid ? `https://www.bilibili.tv/en/video/${aid}` : null
}

function playUrl(seasonId) {
  return seasonId ? `https://www.bilibili.tv/en/play/${seasonId}` : null
}

function highlights(list) {
  return (list || []).map((h) => ({ text: h.str, match: h.match === true }))
}

function normalizeAuthor(author) {
  if (!author) return null
  return {
    mid: author.mid || null,
    name: author.nickname || author.name || null,
    avatar: author.avatar || null
  }
}

function normalizeCard(card) {
  if (!card) return null
  const aid = card.aid || card.avid || null
  const seasonId = card.season_id || card.seasonId || null
  const episodeId = card.episode_id || card.episodeId || null
  return {
    type: card.type || null,
    cardType: card.card_type || null,
    title: card.title || null,
    cover: card.cover || null,
    link: watchUrl(aid) || playUrl(seasonId),
    aid,
    seasonId,
    episodeId,
    view: card.view || null,
    duration: card.duration || null,
    indexShow: card.index_show || null,
    styles: card.style_list || card.styles || [],
    rank: card.rank_info?.rank ?? null,
    unavailable: card.unavailable === true,
    author: normalizeAuthor(card.author)
  }
}

export async function search(keyword, options = {}) {
  const { type = 'video', page = 1, pageSize = 20, qid, sort = 0, durationType = 0 } = options
  if (!keyword || typeof keyword !== 'string') {
    throw new BilibiliError('keyword is required', { code: 'no_keyword' })
  }
  if (!['video', 'anime', 'creator'].includes(type)) {
    throw new BilibiliError('type must be video, anime, or creator', { code: 'invalid_type' })
  }
  const path = type === 'video' ? '/search_v2' : `/search_v2/${type}`
  const data = await request(path, {
    keyword,
    highlight: 1,
    pn: page,
    ps: pageSize,
    qid,
    sort,
    duration_type: durationType
  })
  const items = []
  for (const module of data?.modules || []) {
    for (const item of module.items || []) {
      const mapped = normalizeCard(item)
      items.push({
        module: module.type || null,
        ...mapped,
        highlights: highlights(item.highlights)
      })
    }
  }
  for (const item of data?.items || []) {
    if (type === 'creator') {
      items.push({
        module: 'creator',
        mid: item.mid || null,
        name: item.nickname || null,
        avatar: item.avatar || null,
        fans: item.fans || null,
        archiveCount: item.archive_num || null,
        identity: item.identity || null,
        highlights: highlights(item.highlights)
      })
    } else {
      items.push({
        module: type,
        ...normalizeCard(item),
        highlights: highlights(item.highlights)
      })
    }
  }
  return {
    type,
    keyword,
    page,
    pageSize,
    qid: data?.qid || null,
    hasNext: data?.has_next === true,
    items
  }
}

export async function suggest(keyword) {
  if (!keyword || typeof keyword !== 'string') {
    throw new BilibiliError('keyword is required', { code: 'no_keyword' })
  }
  const data = await request('/search_v2/suggest', { keyword })
  return {
    trackId: data?.track_id || null,
    items: (data?.items || []).map((item) => ({
      keyword: item.keyword,
      type: item.type || null,
      highlights: highlights(item.match)
    }))
  }
}

export async function video(aid) {
  if (!aid) throw new BilibiliError('aid is required', { code: 'no_aid' })
  const data = await request('/ugc/play/info', { aid })
  const a = data?.archive || {}
  return {
    aid: a.aid || String(aid),
    title: a.title || null,
    cover: a.cover || null,
    description: a.desc || null,
    duration: a.duration ?? null,
    pubDate: a.formatted_pub_date || a.pub_date || null,
    state: a.state ?? null,
    link: watchUrl(a.aid || aid),
    uploader: {
      mid: a.uploader?.mid || null,
      name: a.uploader?.name || null,
      avatar: a.uploader?.avatar || null
    },
    stats: {
      views: a.stat?.views || null,
      likes: a.stat?.like_count || null,
      followers: a.stat?.followers || null,
      videos: a.stat?.arcs || null,
      fans: a.stat?.fans || null
    },
    rights: {
      download: a.rights?.download ?? null
    }
  }
}

export async function playurl(aid, options = {}) {
  const { quality = 64, cid, epId } = options
  if (!aid && !epId) throw new BilibiliError('aid is required', { code: 'no_aid' })
  const data = await request('/playurl', {
    aid,
    cid,
    ep_id: epId,
    qn: quality,
    type: 0,
    device: 'wap',
    tf: 0
  }, { prefix: '/intl/gateway/web' })
  const p = data?.playurl || {}
  const videos = (p.video || []).map((item) => {
    const v = item.video_resource || {}
    const s = item.stream_info || {}
    return {
      quality: s.quality ?? v.quality ?? null,
      qualityName: s.desc_words || null,
      width: v.width ?? null,
      height: v.height ?? null,
      codec: v.codecs || null,
      bandwidth: v.bandwidth ?? null,
      size: v.size ?? null,
      duration: v.duration ?? null,
      mimeType: v.mime_type || null,
      url: v.url || null,
      backupUrls: v.backup_url || [],
      id: v.id || null
    }
  })
  const audios = (p.audio_resource || []).map((a) => ({
    quality: a.quality ?? null,
    bandwidth: a.bandwidth ?? null,
    size: a.size ?? null,
    duration: a.duration ?? null,
    codecId: a.codec_id ?? null,
    mimeType: a.mime_type || null,
    url: a.url || null,
    backupUrls: a.backup_url || [],
    id: a.id || null
  }))
  const usable = videos.filter((v) => v.url)
  const bestVideo = usable.sort((a, b) => (b.quality || 0) - (a.quality || 0) || (b.bandwidth || 0) - (a.bandwidth || 0))[0] || null
  const usableAudio = audios.filter((a) => a.url)
  const bestAudio = usableAudio.sort((a, b) => (b.quality || 0) - (a.quality || 0) || (b.bandwidth || 0) - (a.bandwidth || 0))[0] || null
  return {
    quality: p.quality ?? quality,
    duration: p.duration ?? null,
    expireAt: p.expire_at ?? null,
    videos,
    audios,
    bestVideo,
    bestAudio
  }
}

export async function subtitles(aid) {
  if (!aid) throw new BilibiliError('aid is required', { code: 'no_aid' })
  const data = await request('/subtitle', { aid })
  const mapList = (list) => (list || []).map((s) => ({
    id: s.id ?? null,
    language: s.lang ?? s.language ?? null,
    languageCode: s.lang_code ?? s.language_code ?? null,
    title: s.title ?? null,
    url: s.url ?? null,
    isMachine: s.is_machine === true
  }))
  return {
    subtitles: mapList(data?.subtitles),
    videoSubtitles: mapList(data?.video_subtitle)
  }
}

export async function comments(aid, options = {}) {
  const { page = 1, pageSize = 20, sort = 'best' } = options
  if (!aid) throw new BilibiliError('aid is required', { code: 'no_aid' })
  const sortType = sort === 'recent' ? 2 : 1
  const data = await request('/reply/web/root', {
    oid: aid,
    type: 1,
    pn: page,
    ps: pageSize,
    sort_type: sortType
  }, { prefix: '' })
  const mapReply = (r) => ({
    rpid: r.rpid || null,
    parent: r.parent || null,
    root: r.root || null,
    message: r.content?.message || null,
    likeCount: Number(r.like_count || 0),
    replyCount: Number(r.count || 0),
    time: r.ctime_text || null,
    isTop: r.is_top === 1,
    member: {
      mid: r.member?.mid || null,
      name: r.member?.name || null,
      avatar: r.member?.face || null
    },
    replies: (r.replies || []).map(mapReply)
  })
  return {
    total: data?.total ?? null,
    totalText: data?.total_text || null,
    cursor: data?.cursor ?? null,
    tabs: (data?.tabs || []).map((t) => ({
      type: t.type,
      name: t.name,
      selected: t.select === true
    })),
    replies: (data?.replies || []).map(mapReply)
  }
}

export async function user(mid) {
  if (!mid) throw new BilibiliError('mid is required', { code: 'no_mid' })
  const data = await request('/user/card', { mid })
  return {
    mid: data?.mid || String(mid),
    nickname: data?.nickname || null,
    signature: data?.sign || null,
    avatar: data?.avatar || null,
    fans: data?.fans ?? null,
    likes: data?.like ?? null,
    archiveCount: data?.archive_num ?? null,
    isFollowed: data?.is_followed === true,
    isSelf: data?.is_self === true
  }
}

export async function trendingOgv() {
  const data = await request('/home/ogv/trending')
  return (data?.cards || []).map(normalizeCard)
}

export async function animeTop() {
  const data = await request('/anime/top_hits')
  return (data?.cards || []).map(normalizeCard)
}

export async function animeTimeline() {
  const data = await request('/anime/timeline')
  return (data?.items || []).map((day) => ({
    day: day.day_of_week || null,
    dayName: day.full_day_of_week || null,
    date: day.full_date_text || null,
    isToday: day.is_today === true,
    cards: (day.cards || []).map(normalizeCard)
  }))
}

export async function season(seasonId) {
  if (!seasonId) throw new BilibiliError('seasonId is required', { code: 'no_season' })
  const data = await request('/ogv/play/season_info', { season_id: seasonId })
  const s = data?.season || {}
  return {
    seasonId: s.season_id || String(seasonId),
    title: s.title || null,
    originalTitle: s.origin_name || null,
    alias: s.alias_name || null,
    type: s.season_type || null,
    area: s.area_names || [],
    styles: s.styles || [],
    description: s.description || null,
    cover: s.horizontal_cover || s.vertical_cover || null,
    view: s.view || null,
    episodesText: s.total_episodes_text || null,
    payPolicy: s.pay_policy || null,
    finished: s.is_finished === true,
    link: playUrl(s.season_id || seasonId)
  }
}

export async function episodes(seasonId) {
  if (!seasonId) throw new BilibiliError('seasonId is required', { code: 'no_season' })
  const data = await request('/ogv/play/episodes', { season_id: seasonId })
  return (data?.sections || []).map((section) => ({
    title: section.title || null,
    range: section.ep_list_title || null,
    episodes: (section.episodes || []).map((ep) => ({
      episodeId: ep.episode_id || null,
      title: ep.title_display || ep.short_title_display || null,
      cover: ep.cover || null,
      publishTime: ep.publish_time || null,
      limit: ep.limit ?? null,
      limitText: ep.limit_text || null,
      premium: ep.limit_text === 'Premium' || (ep.limit ?? 0) > 0
    }))
  }))
}

export async function download(url, path, options = {}) {
  const { timeout = 600000 } = options
  if (!url) throw new BilibiliError('url is required', { code: 'no_url' })
  if (!path) throw new BilibiliError('path is required', { code: 'no_path' })
  const res = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      referer: REFERER,
      'accept-language': 'en-US,en;q=0.9'
    },
    signal: AbortSignal.timeout(timeout)
  })
  if (!res.ok || !res.body) {
    throw new BilibiliError(`HTTP ${res.status}`, { code: res.status, status: res.status, url })
  }
  await mkdir(dirname(path), { recursive: true })
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path))
  return {
    path,
    size: Number(res.headers.get('content-length') || 0),
    contentType: res.headers.get('content-type')
  }
}

export { API, GATEWAY, USER_AGENT, REFERER, BilibiliError }

export default {
  API,
  GATEWAY,
  BilibiliError,
  setLocale,
  getLocale,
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
  download
}

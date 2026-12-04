export const TV_MEDIA_FOLDER_URL = 'https://drive.google.com/drive/folders/164ITV_OLwMXw9LtWYY6Fo_JmmfzFQMda'
const TV_MEDIA_ENDPOINT = 'https://script.google.com/macros/s/AKfycbyIL8ZMvUw81mrYBVUKpN2DqelSJm7wkgtR-5vHkeLvDbu0qORZxhc86RBdRp5hUrme/exec'
const TV_SETTINGS_SHEET_ID = '1CBz9oPc9FMiEu545NX-wJZl_fzUsX_rqggtVwaAlM7k'
const TV_SETTINGS_MEDIA_GID = '1579358833'
export const TV_VIDEO_CHUNK_SIZE = 4 * 1024 * 1024
const tvVideoBlobCache = new Map<string, Blob>()
const tvVideoBlobRequests = new Map<
  string,
  {
    promise: Promise<Blob>
    listeners: Set<(loadedBytes: number, totalBytes: number) => void>
    progress: { loadedBytes: number; totalBytes: number } | null
  }
>()

export interface TvMediaSlide {
  id: string
  name: string
  mimeType: string
  updatedAt: string
  url: string
  durationSeconds?: number
}

interface TvVideoChunk {
  id: string
  chunk: number
  start: number
  total: number
  mimeType: string
  base64: string
}

interface TvMediaJsonpResponse<T> {
  data?: T
  error?: string
}

export type TvSocialVideo = { provider: 'tiktok' | 'youtube'; id: string }

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        cell += character
      }
    } else if (character === '"') {
      quoted = true
    } else if (character === ',') {
      row.push(cell)
      cell = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some(value => value.trim())) rows.push(row)
      row = []
      cell = ''
    } else {
      cell += character
    }
  }
  if (cell || row.length) {
    row.push(cell)
    if (row.some(value => value.trim())) rows.push(row)
  }
  return rows
}

export function getYouTubeVideoId(link: string): string | null {
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null

  const host = url.hostname.toLowerCase()
  let videoId: string | null = null
  if (host === 'youtu.be') {
    videoId = url.pathname.split('/').filter(Boolean)[0] ?? null
  } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
    videoId = url.searchParams.get('v')
      ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1]
      ?? null
  }
  return videoId && /^[\w-]{11}$/.test(videoId) ? videoId : null
}

export async function fetchTvSocialVideos(): Promise<TvSocialVideo[]> {
  const sheetUrl = new URL(`https://docs.google.com/spreadsheets/d/${TV_SETTINGS_SHEET_ID}/gviz/tq`)
  sheetUrl.searchParams.set('tqx', 'out:csv')
  sheetUrl.searchParams.set('gid', TV_SETTINGS_MEDIA_GID)
  sheetUrl.searchParams.set('_t', String(Date.now()))

  const sheetController = new AbortController()
  const sheetTimeout = globalThis.setTimeout(() => sheetController.abort(), 15_000)
  let response: Response
  let csv: string
  try {
    response = await fetch(sheetUrl, { cache: 'no-store', signal: sheetController.signal })
    csv = await response.text()
  } finally {
    globalThis.clearTimeout(sheetTimeout)
  }
  if (!response.ok || csv.trimStart().startsWith('<!')) {
    throw new Error('Sheet MEDIA TV tidak dapat dibaca. Pastikan spreadsheet dapat dilihat oleh Atlas.')
  }

  const links = parseCsvRows(csv)
    .flat()
    .map(value => value.trim())
    .filter(value => /^https?:\/\/(?:www\.)?(?:vt\.|vm\.)?tiktok\.com\//i.test(value) || getYouTubeVideoId(value) !== null)
  const uniqueLinks = [...new Set(links)]
  const videos = await Promise.all(uniqueLinks.map(async (link): Promise<TvSocialVideo> => {
    const youtubeId = getYouTubeVideoId(link)
    if (youtubeId) return { provider: 'youtube', id: youtubeId }

    const embedUrl = new URL('https://www.tiktok.com/oembed')
    embedUrl.searchParams.set('url', link)
    const embedController = new AbortController()
    const embedTimeout = globalThis.setTimeout(() => embedController.abort(), 15_000)
    let embedResponse: Response
    try {
      embedResponse = await fetch(embedUrl, { cache: 'no-store', signal: embedController.signal })
    } finally {
      globalThis.clearTimeout(embedTimeout)
    }
    if (!embedResponse.ok) throw new Error(`TikTok tidak dapat membaca link dari sheet (HTTP ${embedResponse.status}).`)

    const embedData: unknown = await embedResponse.json()
    if (typeof embedData !== 'object' || embedData === null || !('html' in embedData) || typeof embedData.html !== 'string') {
      throw new Error('TikTok mengirim data embed dengan format yang tidak sesuai.')
    }
    const postId = embedData.html.match(/data-video-id=["'](\d+)["']/)?.[1]
    if (!postId) throw new Error('ID video tidak ditemukan pada salah satu link TikTok di sheet MEDIA TV.')
    return { provider: 'tiktok', id: postId }
  }))
  return videos.filter((video, index) =>
    videos.findIndex(candidate => candidate.provider === video.provider && candidate.id === video.id) === index,
  )
}

export function parseTvMediaList(value: unknown): TvMediaSlide[] {
  if (!Array.isArray(value)) throw new Error('Apps Script mengirim daftar media TV yang tidak sesuai.')

  return value.flatMap((entry): TvMediaSlide[] => {
    if (typeof entry !== 'object' || entry === null) return []
    const item = entry as Record<string, unknown>
    const { id, name, mimeType, updatedAt, url } = item
    if (
      typeof id !== 'string'
      || typeof name !== 'string'
      || typeof mimeType !== 'string'
      || typeof url !== 'string'
      || !(mimeType.startsWith('image/') || mimeType.startsWith('video/') || mimeType === 'application/pdf')
    ) return []

    let parsedUrl: URL
    try {
      parsedUrl = new URL(url)
    } catch {
      return []
    }
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'drive.google.com') return []

    return [{
      id,
      name,
      mimeType,
      updatedAt: typeof updatedAt === 'string' ? updatedAt : '',
      ...(typeof item.durationSeconds === 'number' && Number.isFinite(item.durationSeconds) && item.durationSeconds > 0
        ? { durationSeconds: Math.ceil(item.durationSeconds) }
        : {}),
      url: mimeType.startsWith('image/')
        ? `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w1920`
        : url,
    }]
  })
}

function requestTvMediaJsonp<T>(
  parameters: Record<string, string>,
  timeoutMessage: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const callbackName = `__atlasTvMediaCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`
    const script = document.createElement('script')
    const url = new URL(TV_MEDIA_ENDPOINT)
    for (const [key, value] of Object.entries(parameters)) {
      url.searchParams.set(key, value)
    }
    url.searchParams.set('callback', callbackName)
    url.searchParams.set('t', String(Date.now()))

    const cleanup = () => {
      window.clearTimeout(timeout)
      Reflect.deleteProperty(window, callbackName)
      script.remove()
    }
    const timeout = window.setTimeout(() => {
      cleanup()
      reject(new Error(timeoutMessage))
    }, 60_000)

    Object.defineProperty(window, callbackName, {
      configurable: true,
      value: (result: TvMediaJsonpResponse<T>) => {
        cleanup()
        if (result.error) {
          reject(new Error(result.error))
          return
        }
        if (result.data === undefined) {
          reject(new Error('Apps Script tidak mengirim data media TV.'))
          return
        }
        resolve(result.data)
      },
    })
    script.onerror = () => {
      cleanup()
      reject(new Error('Tidak dapat menghubungi Apps Script untuk media TV.'))
    }
    script.src = url.toString()
    document.head.appendChild(script)
  })
}

export function decodeTvVideoChunk(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

async function requestTvVideoChunk(id: string, chunk: number): Promise<TvVideoChunk> {
  return requestTvMediaJsonp<TvVideoChunk>(
    { action: 'getTvVideoChunk', id, chunk: String(chunk) },
    `Waktu tunggu bagian video TV ${chunk + 1} habis.`,
  )
}

export async function fetchTvVideoBlob(
  id: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
): Promise<Blob> {
  const firstChunk = await requestTvVideoChunk(id, 0)
  if (Array.isArray(firstChunk) || typeof firstChunk !== 'object' || firstChunk === null) {
    throw new Error('Apps Script TV belum diperbarui untuk mengirim video. Perbarui dan deploy apps-script/TvMediaApi.gs.')
  }
  if (
    firstChunk.id !== id ||
    firstChunk.chunk !== 0 ||
    firstChunk.start !== 0 ||
    !Number.isSafeInteger(firstChunk.total) ||
    firstChunk.total <= 0 ||
    !firstChunk.mimeType.startsWith('video/') ||
    typeof firstChunk.base64 !== 'string'
  ) {
    throw new Error('Apps Script mengirim metadata video TV yang tidak valid.')
  }

  const totalChunks = Math.ceil(firstChunk.total / TV_VIDEO_CHUNK_SIZE)
  const chunks: Uint8Array[] = new Array(totalChunks)
  chunks[0] = decodeTvVideoChunk(firstChunk.base64)
  if (chunks[0].byteLength !== Math.min(TV_VIDEO_CHUNK_SIZE, firstChunk.total)) {
    throw new Error('Ukuran bagian video TV pertama tidak sesuai.')
  }
  let loadedBytes = chunks[0].byteLength
  onProgress?.(loadedBytes, firstChunk.total)

  for (let startChunk = 1; startChunk < totalChunks; startChunk += 3) {
    const batch = Array.from(
      { length: Math.min(3, totalChunks - startChunk) },
      (_, index) => startChunk + index,
    )
    const batchResults = await Promise.all(
      batch.map(chunk => requestTvVideoChunk(id, chunk)),
    )

    batchResults.forEach((result, index) => {
      const chunkIndex = batch[index]
      const expectedStart = chunkIndex * TV_VIDEO_CHUNK_SIZE
      if (
        result.id !== id ||
        result.chunk !== chunkIndex ||
        result.start !== expectedStart ||
        result.total !== firstChunk.total ||
        result.mimeType !== firstChunk.mimeType ||
        typeof result.base64 !== 'string'
      ) {
        throw new Error(`Apps Script mengirim bagian video TV ${chunkIndex + 1} yang tidak valid.`)
      }

      const bytes = decodeTvVideoChunk(result.base64)
      const expectedLength = Math.min(
        TV_VIDEO_CHUNK_SIZE,
        firstChunk.total - expectedStart,
      )
      if (bytes.byteLength !== expectedLength) {
        throw new Error(`Ukuran bagian video TV ${chunkIndex + 1} tidak sesuai.`)
      }
      chunks[chunkIndex] = bytes
      loadedBytes += bytes.byteLength
    })
    onProgress?.(loadedBytes, firstChunk.total)
  }

  if (loadedBytes !== firstChunk.total) {
    throw new Error('Video TV yang diterima ukurannya tidak sesuai.')
  }

  const blobParts = chunks.map((chunk) => {
    const buffer = new ArrayBuffer(chunk.byteLength)
    new Uint8Array(buffer).set(chunk)
    return buffer
  })
  return new Blob(blobParts, { type: firstChunk.mimeType })
}

export function fetchTvVideoBlobCached(
  id: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
): Promise<Blob> {
  const cachedBlob = tvVideoBlobCache.get(id)
  if (cachedBlob) {
    onProgress?.(cachedBlob.size, cachedBlob.size)
    return Promise.resolve(cachedBlob)
  }

  const existingRequest = tvVideoBlobRequests.get(id)
  if (existingRequest) {
    if (onProgress) {
      existingRequest.listeners.add(onProgress)
      if (existingRequest.progress) {
        onProgress(
          existingRequest.progress.loadedBytes,
          existingRequest.progress.totalBytes,
        )
      }
    }
    return existingRequest.promise
  }

  const listeners = new Set<(loadedBytes: number, totalBytes: number) => void>()
  if (onProgress) listeners.add(onProgress)
  let request: {
    promise: Promise<Blob>
    listeners: Set<(loadedBytes: number, totalBytes: number) => void>
    progress: { loadedBytes: number; totalBytes: number } | null
  }
  const promise = fetchTvVideoBlob(id, (loadedBytes, totalBytes) => {
    request.progress = { loadedBytes, totalBytes }
    request.listeners.forEach(listener => listener(loadedBytes, totalBytes))
  })
    .then(blob => {
      tvVideoBlobCache.set(id, blob)
      return blob
    })
    .finally(() => {
      tvVideoBlobRequests.delete(id)
    })
  request = { promise, listeners, progress: null }
  tvVideoBlobRequests.set(id, request)
  return promise
}

export async function fetchTvMedia(): Promise<TvMediaSlide[]> {
  const data = await requestTvMediaJsonp<unknown>(
    { action: 'listTvMedia' },
    'Waktu tunggu daftar media TV dari Apps Script habis.',
  )
  return parseTvMediaList(data)
}

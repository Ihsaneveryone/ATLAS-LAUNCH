const TV_MEDIA_FOLDER_ID = '164ITV_OLwMXw9LtWYY6Fo_JmmfzFQMda'
const TV_VIDEO_CHUNK_SIZE = 4 * 1024 * 1024

function doGet(event) {
  const callback = String(event.parameter.callback || '')
  if (!/^[A-Za-z_$][0-9A-Za-z_$]*$/.test(callback)) {
    return ContentService.createTextOutput('Invalid callback').setMimeType(ContentService.MimeType.TEXT)
  }

  try {
    if (event.parameter.action === 'getTvVideoChunk') {
      return jsonp_(callback, { data: getTvVideoChunk_(event.parameter) })
    }

    return jsonp_(callback, { data: listTvMedia_() })
  } catch (error) {
    return jsonp_(callback, { error: error instanceof Error ? error.message : String(error) })
  }
}

function authorizeTvMediaAccess() {
  const media = listTvMedia_()
  const response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(TV_MEDIA_FOLDER_ID) + '?fields=id',
    {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    },
  )
  if (response.getResponseCode() !== 200) {
    throw new Error('Akses streaming video Drive gagal (HTTP ' + response.getResponseCode() + ').')
  }
  return media
}

function listTvMedia_() {
  const folder = DriveApp.getFolderById(TV_MEDIA_FOLDER_ID)
  const cache = CacheService.getScriptCache()

  const files = folder.getFiles()
  const media = []
  while (files.hasNext()) {
    const file = files.next()
    const mimeType = file.getMimeType()
    const isImage = mimeType.indexOf('image/') === 0
    const isVideo = mimeType.indexOf('video/') === 0
    const isPdf = mimeType === 'application/pdf'
    if (!isImage && !isVideo && !isPdf) continue

    const id = file.getId()
    media.push({
      id: id,
      name: file.getName(),
      mimeType: mimeType,
      updatedAt: file.getLastUpdated().toISOString(),
      durationSeconds: isVideo ? getVideoDurationSeconds_(id, cache) : null,
      url: isPdf || isVideo
        ? 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview'
        : 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(id),
    })
  }

  return media.sort(function (left, right) {
    return left.name.localeCompare(right.name)
  })
}

function getTvVideoChunk_(parameters) {
  const fileId = String(parameters.id || '')
  const chunkIndex = Number(parameters.chunk)
  if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) throw new Error('ID video TV tidak valid.')
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) throw new Error('Bagian video TV tidak valid.')

  const file = DriveApp.getFileById(fileId)
  if (file.getMimeType().indexOf('video/') !== 0) throw new Error('File yang diminta bukan video.')

  const parents = file.getParents()
  let belongsToTvFolder = false
  while (parents.hasNext()) {
    if (parents.next().getId() === TV_MEDIA_FOLDER_ID) {
      belongsToTvFolder = true
      break
    }
  }
  if (!belongsToTvFolder) throw new Error('Video tidak ada di folder TV Display.')

  const size = file.getSize()
  const start = chunkIndex * TV_VIDEO_CHUNK_SIZE
  if (start >= size) throw new Error('Bagian video TV berada di luar ukuran file.')
  const end = Math.min(start + TV_VIDEO_CHUNK_SIZE, size) - 1
  const response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
    {
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        Range: 'bytes=' + start + '-' + end,
      },
      muteHttpExceptions: true,
    },
  )

  const responseCode = response.getResponseCode()
  const content = response.getContent()
  if (responseCode === 200 && start === 0 && size <= TV_VIDEO_CHUNK_SIZE && content.length === size) {
    return {
      id: fileId,
      chunk: chunkIndex,
      start: start,
      total: size,
      mimeType: file.getMimeType(),
      base64: Utilities.base64Encode(content),
    }
  }
  if (responseCode !== 206) {
    throw new Error('Google Drive gagal mengirim bagian video (HTTP ' + responseCode + ').')
  }
  if (content.length !== end - start + 1) {
    throw new Error('Ukuran bagian video dari Google Drive tidak sesuai.')
  }
  const responseHeaders = response.getAllHeaders()
  const contentRangeKey = Object.keys(responseHeaders).find(function (key) {
    return key.toLowerCase() === 'content-range'
  })
  const contentRange = contentRangeKey ? String(responseHeaders[contentRangeKey]) : ''
  if (contentRange !== 'bytes ' + start + '-' + end + '/' + size) {
    throw new Error('Google Drive mengirim rentang byte video yang tidak sesuai.')
  }

  return {
    id: fileId,
    chunk: chunkIndex,
    start: start,
    total: size,
    mimeType: file.getMimeType(),
    base64: Utilities.base64Encode(content),
  }
}

function getVideoDurationSeconds_(fileId, cache) {
  const cacheKey = 'tv-video-duration-' + fileId
  const cachedDuration = cache.get(cacheKey)
  if (cachedDuration !== null) return Number(cachedDuration) || null

  const response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?fields=videoMediaMetadata(durationMillis)',
    {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    },
  )
  if (response.getResponseCode() !== 200) {
    throw new Error('Durasi video Drive tidak bisa dibaca (HTTP ' + response.getResponseCode() + '). Pastikan izin Drive API tersedia dan video sudah diproses.')
  }

  const metadata = JSON.parse(response.getContentText())
  const durationMillis = Number(metadata.videoMediaMetadata && metadata.videoMediaMetadata.durationMillis)
  if (!Number.isFinite(durationMillis) || durationMillis <= 0) {
    cache.put(cacheKey, '0', 300)
    return null
  }

  const durationSeconds = Math.ceil(durationMillis / 1000)
  cache.put(cacheKey, String(durationSeconds), 21600)
  return durationSeconds
}

function jsonp_(callback, payload) {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c')
  return ContentService.createTextOutput(callback + '(' + json + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT)
}

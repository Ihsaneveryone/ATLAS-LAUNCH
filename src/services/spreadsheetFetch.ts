export interface SpreadsheetFetchOptions {
  timeoutMs?: number
  retries?: number
  cache?: RequestCache
}

const DEFAULT_TIMEOUT_MS = 25_000
const DEFAULT_RETRIES = 2

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fetchSpreadsheetText(
  url: string | URL,
  sheetName: string,
  options: SpreadsheetFetchOptions = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const retries = options.retries ?? DEFAULT_RETRIES
  let lastError: unknown

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    let retryable = true

    try {
      const response = await fetch(url, {
        cache: options.cache ?? "no-store",
        signal: controller.signal,
      })
      const text = await response.text()

      if (!response.ok) {
        retryable =
          response.status === 408 ||
          response.status === 429 ||
          response.status >= 500
        throw new Error(`HTTP ${response.status} untuk sheet "${sheetName}"`)
      }

      if (/^\s*<(?:!doctype\s+html|html\b)/i.test(text)) {
        retryable = false
        throw new Error(
          `Sheet "${sheetName}" mengembalikan halaman HTML. Pastikan akses spreadsheet disetel ke "Anyone with the link can view".`,
        )
      }

      return text
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "AbortError"
      lastError = isTimeout
        ? new Error(`Timeout membaca sheet "${sheetName}" setelah ${timeoutMs / 1000} detik.`)
        : error

      if (!retryable || attempt >= retries) break
      await wait(350 * (attempt + 1))
    } finally {
      clearTimeout(timeout)
    }
  }

  const reason =
    lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(
    `Tidak dapat membaca sheet "${sheetName}" setelah ${retries + 1} percobaan: ${reason}`,
  )
}

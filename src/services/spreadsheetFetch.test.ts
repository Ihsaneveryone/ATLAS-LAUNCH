import { afterEach, describe, expect, it, vi } from "vitest"
import { fetchSpreadsheetText } from "./spreadsheetFetch"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("fetchSpreadsheetText", () => {
  it("retries a transient server error and returns the successful response", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("NIK,NAMA\n1,Test", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      fetchSpreadsheetText("https://sheets.test/export", "USERS", {
        retries: 1,
        timeoutMs: 1_000,
      }),
    ).resolves.toContain("NIK,NAMA")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not retry a permission error", async () => {
    const fetchMock = vi.fn(async () => new Response("Forbidden", { status: 403 }))
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      fetchSpreadsheetText("https://sheets.test/export", "TARGET", {
        retries: 2,
      }),
    ).rejects.toThrow('HTTP 403 untuk sheet "TARGET"')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("explains when Google Sheets returns an HTML access page", async () => {
    const fetchMock = vi.fn(async () =>
      new Response("<!doctype html><html></html>", { status: 200 }),
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      fetchSpreadsheetText("https://sheets.test/export", "PROTEKSI"),
    ).rejects.toThrow("Anyone with the link can view")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

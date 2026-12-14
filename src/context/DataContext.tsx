import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react"

import { YTD_PERFORMANCE } from "../data/mockData"

import { fetchUsers } from "../services/sheetsApi"

import type { TeamEmployeeSummary } from "../services/rawDataApi"

import { buildRawPerformance, fetchMenuConfig } from "../services/rawDataApi"

import { fetchPencapaianToko, type TokoRow } from "../services/tokoApi"

import { niksMatch } from "../services/nik"

import { isSupervisorJobTitle, normalizeJobTitle } from "../services/jobTitle"

import type {
  User,
  PerformanceData,
  DailyTrend,
  KPIItem,
} from "../data/mockData"

function emptyPerformance(workingDays = 1): PerformanceData {
  const safeDays = Math.max(workingDays, 1)

  return {
    achievement: 0,

    target: 0,

    targetMTD: 0,

    actual: 0,

    acv: 0,

    workingDays: safeDays,

    kpis: [] as KPIItem[],

    ranking: [],

    dailyTrend: [],

    monthlyTrend: [],
  }
}

export interface AtlasData {
  users: User[]

  todayPerf: PerformanceData

  mtdPerf: PerformanceData

  ytdPerf: PerformanceData

  dailyDate: string

  teamTodayTrend: DailyTrend[]

  teamMtdTrend: DailyTrend[]

  teamTodayEmployees: TeamEmployeeSummary[]

  teamMtdEmployees: TeamEmployeeSummary[]

  teamFullMonthEmployees: TeamEmployeeSummary[]

  loading: boolean

  error: string | null

  salesAttributionWarning: string | null

  usingLive: boolean

  debugLog: string[]

  menuConfig: Record<string, boolean>

  tokoRows: TokoRow[]

  reload: (nik: string, bypassCache?: boolean) => void

  reloadMenuConfig: () => void
}

export const DataContext = createContext<AtlasData>({
  users: [],

  todayPerf: emptyPerformance(1),

  mtdPerf: emptyPerformance(1),

  ytdPerf: YTD_PERFORMANCE,

  dailyDate: "",

  teamTodayTrend: [],

  teamMtdTrend: [],

  teamTodayEmployees: [],

  teamMtdEmployees: [],

  teamFullMonthEmployees: [],

  loading: false,

  error: null,

  salesAttributionWarning: null,

  usingLive: false,

  debugLog: [],

  menuConfig: {},

  tokoRows: [],

  reload: () => {},

  reloadMenuConfig: () => {},
})

export function useAtlasData() {
  return useContext(DataContext)
}

export function DataProvider({ children }: { children: ReactNode }) {
  const reloadRequestIdRef = useRef(0)
  const menuConfigRequestInFlightRef = useRef(false)

  const [data, setData] =
    useState<Omit<AtlasData, "reload" | "reloadMenuConfig">>({
      users: [],

      todayPerf: emptyPerformance(1),

      mtdPerf: emptyPerformance(1),

      ytdPerf: YTD_PERFORMANCE,

      dailyDate: "",

      teamTodayTrend: [],

      teamMtdTrend: [],

      teamTodayEmployees: [],

      teamMtdEmployees: [],

      teamFullMonthEmployees: [],

      loading: false,

      error: null,

      salesAttributionWarning: null,

      usingLive: false,

      debugLog: [],

      menuConfig: {},

      tokoRows: [],
    })

  const reloadMenuConfig = useCallback(() => {
    if (menuConfigRequestInFlightRef.current) return
    menuConfigRequestInFlightRef.current = true

    fetchMenuConfig()
      .then((menuConfig) => {
        setData((prev) => ({ ...prev, menuConfig }))
      })
      .catch((error: unknown) => {
        console.warn(
          "[MENU-CONFIG] Gagal memuat konfigurasi; konfigurasi terakhir tetap digunakan.",
          error,
        )
      })
      .finally(() => {
        menuConfigRequestInFlightRef.current = false
      })
  }, [])

  // Fetch users + menu config on mount, then poll every 5 minutes.

  // Also re-fetch when tab becomes visible (handles background throttling)

  useEffect(() => {
    fetchUsers()
      .then((users) => {
        if (users.length > 0) setData((prev) => ({ ...prev, users }))
      })
      .catch((error: unknown) => {
        console.warn("[USERS] Gagal memuat daftar pengguna.", error)
      })

    reloadMenuConfig()

    const interval = setInterval(reloadMenuConfig, 5 * 60_000)

    const onVisible = () => {
      if (document.visibilityState === "visible") reloadMenuConfig()
    }

    document.addEventListener("visibilitychange", onVisible)

    return () => {
      clearInterval(interval)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [reloadMenuConfig])

  const log = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString("id-ID")

    if (import.meta.env.DEV) {
      console.warn(`[ATLAS ${ts}] ${msg}`)

      setData((prev) => ({
        ...prev,
        debugLog: [...prev.debugLog.slice(-19), `[${ts}] ${msg}`],
      }))
    }
  }, [])

  const reload = useCallback(
    async (nik: string, bypassCache = false) => {
      const requestId = ++reloadRequestIdRef.current

      setData((prev) => ({
        ...prev,

        loading: true,

        error: null,

        debugLog: import.meta.env.DEV
          ? [
              `[${new Date().toLocaleTimeString("id-ID")}] reload() untuk NIK: ${nik}`,
            ]
          : [],
      }))

      log("Test koneksi ke Google…")

      void fetch("https://docs.google.com/favicon.ico", { mode: "no-cors" })

        .then((ping) => log(`Koneksi OK (mode: no-cors, type: ${ping.type})`))

        .catch((pingErr: any) =>
          log(`GAGAL koneksi: ${pingErr?.message ?? pingErr}`),
        )

      const tokoRowsPromise = fetchPencapaianToko()

        .then((rows) => ({ rows, error: null as unknown }))

        .catch((error) => ({ rows: [] as TokoRow[], error }))

      // ── USERS ────────────────────────────────────────────────────

      let liveUsers: User[] = []

      try {
        log("Mengambil data users…")

        const fetched = await fetchUsers()

        log(`✅ USERS: ${fetched.length} karyawan`)

        if (fetched.length > 0) liveUsers = fetched
      } catch (e: any) {
        log(`❌ USERS gagal: ${e?.message ?? e}`)
      }

      // ── RAW DATA (COPAS S2) ───────────────────────────────────────

      let todayPerf = emptyPerformance(1)

      let mtdPerf = emptyPerformance(1)

      let dailyDate = ""

      let teamTodayTrend: DailyTrend[] = []

      let teamMtdTrend: DailyTrend[] = []

      let teamTodayEmployees: TeamEmployeeSummary[] = []

      let teamMtdEmployees: TeamEmployeeSummary[] = []

      let teamFullMonthEmployees: TeamEmployeeSummary[] = []

      let rawPerfError: string | null = null
      let salesAttributionWarning: string | null = null

      try {
        log("Mengolah data mentah COPAS S2…")

        // Hanya NIK dengan role 'user' yang masuk ranking — exclude admin & NIK anomali

        const validNiks = new Set(
          liveUsers.filter((u) => u.role === "user").map((u) => u.nik),
        )

        const currentUser = liveUsers.find((candidate) => niksMatch(candidate.nik, nik))
        const currentNormalizedTitle = normalizeJobTitle(currentUser?.jobTitle)
        const loadAllTransactions =
          !currentUser ||
          isSupervisorJobTitle(currentUser.jobTitle) ||
          currentNormalizedTitle === "MANAGER" ||
          currentUser.role === "admin"

        const result = await buildRawPerformance(
          nik,
          log,
          validNiks,
          loadAllTransactions,
          bypassCache,
          !loadAllTransactions,
        )
        salesAttributionWarning = result.salesAttributionWarning

        const visibleRanking = (ranking: typeof result.todayPerf.ranking) =>
          ranking

            .filter((employee) => {
              return (
                !isSupervisorJobTitle(employee.jobTitle) &&
                !liveUsers.some(
                  (candidate) =>
                    niksMatch(candidate.nik, employee.nik) &&
                    isSupervisorJobTitle(candidate.jobTitle),
                )
              )
            })

            .map((employee, index) => ({ ...employee, rank: index + 1 }))

        const todayRanking = visibleRanking(result.todayPerf.ranking).map(
          (employee) => {
            const user = liveUsers.find((candidate) =>
              niksMatch(candidate.nik, employee.nik),
            )

            return user?.nama?.trim()
              ? { ...employee, nama: user.nama.trim() }
              : employee
          },
        )

        todayPerf = { ...result.todayPerf, ranking: todayRanking }

        mtdPerf = result.mtdPerf

        dailyDate = result.dailyDate

        teamTodayTrend = result.teamTodayTrend

        teamMtdTrend = result.teamMtdTrend

        // Today memakai nama resmi USERS agar nama placeholder seperti Default

        // dari transaksi tidak menimpa nama karyawan.

        teamTodayEmployees = result.teamTodayEmployees.map((employee) => {
          const user = liveUsers.find((candidate) =>
            niksMatch(candidate.nik, employee.nik),
          )

          return {
            ...employee,

            ...(user?.nama?.trim() ? { nama: user.nama.trim() } : {}),

            userZone: user?.userZone,
          }
        })

        const officialUser = (nik: string) =>
          liveUsers.find((candidate) => niksMatch(candidate.nik, nik))

        teamMtdEmployees = result.teamMtdEmployees.map((employee) => {
          const user = officialUser(employee.nik)

          return {
            ...employee,

            ...(user?.nama?.trim() ? { nama: user.nama.trim() } : {}),

            userZone: user?.userZone,
          }
        })

        teamFullMonthEmployees = result.teamFullMonthEmployees.map(
          (employee) => {
            const user = officialUser(employee.nik)

            return {
              ...employee,

              ...(user?.nama?.trim() ? { nama: user.nama.trim() } : {}),

              userZone: user?.userZone,
            }
          },
        )

        mtdPerf = {
          ...mtdPerf,

          ranking: visibleRanking(mtdPerf.ranking).map((employee) => {
            const user = officialUser(employee.nik)

            return user?.nama?.trim()
              ? { ...employee, nama: user.nama.trim() }
              : employee
          }),
        }
      } catch (e: any) {
        const msg = e?.message ?? String(e)

        rawPerfError = `Gagal ambil data performa spreadsheet: ${msg}`

        log(`❌ Error: ${msg}`)
      }

      const anyLive =
        liveUsers.length > 0 || todayPerf.actual > 0 || mtdPerf.actual > 0

      const ts = new Date().toLocaleTimeString("id-ID")

      if (requestId !== reloadRequestIdRef.current) return

      setData((prev) => ({
        ...prev,

        users: liveUsers.length > 0 ? liveUsers : prev.users,

        todayPerf: rawPerfError && prev.usingLive ? prev.todayPerf : todayPerf,

        mtdPerf: rawPerfError && prev.usingLive ? prev.mtdPerf : mtdPerf,

        ytdPerf: YTD_PERFORMANCE,

        dailyDate: rawPerfError && prev.usingLive ? prev.dailyDate : dailyDate,

        teamTodayTrend:
          rawPerfError && prev.usingLive ? prev.teamTodayTrend : teamTodayTrend,

        teamMtdTrend:
          rawPerfError && prev.usingLive ? prev.teamMtdTrend : teamMtdTrend,

        teamTodayEmployees:
          rawPerfError && prev.usingLive
            ? prev.teamTodayEmployees
            : teamTodayEmployees,

        teamMtdEmployees:
          rawPerfError && prev.usingLive
            ? prev.teamMtdEmployees
            : teamMtdEmployees,

        teamFullMonthEmployees:
          rawPerfError && prev.usingLive
            ? prev.teamFullMonthEmployees
            : teamFullMonthEmployees,

        loading: false,

        error: rawPerfError,

        salesAttributionWarning:
          rawPerfError && prev.usingLive
            ? prev.salesAttributionWarning
            : salesAttributionWarning,

        usingLive: anyLive,

        debugLog: [
          ...prev.debugLog,
          `[${ts}] ${anyLive ? "✅ Data sales siap" : "⚠ Data sales kosong"}`,
        ],
      }))

      // Store-level and MGB data load independently after the sales dashboard is ready.

      log("Mengambil data Pencapaian Toko…")

      const tokoResult = await tokoRowsPromise

      if (requestId !== reloadRequestIdRef.current) return

      if (tokoResult.error) {
        const message =
          tokoResult.error instanceof Error
            ? tokoResult.error.message
            : String(tokoResult.error)

        log(`❌ Pencapaian Toko gagal: ${message}`)

        return
      }

      log(`✅ Pencapaian Toko: ${tokoResult.rows.length} baris`)

      setData((prev) => ({ ...prev, tokoRows: tokoResult.rows }))
    },
    [log],
  )

  return (
    <DataContext.Provider value={{ ...data, reload, reloadMenuConfig }}>
      {children}
    </DataContext.Provider>
  )
}

import {
  buildBestProductReport,
  fetchBestProductRows,
} from './bestProductApi'
import { fetchSpreadsheetText } from './spreadsheetFetch'

const SHEET_ID = '1mNGKDPFNnF1Ca0CtNzyriwTE8zjuwdJei0RafXxna38'

function parseCSV(text: string): string[][] {
  // Iterasi seluruh teks (bukan split per baris dulu) — sel yang mengandung
  // enter literal di dalam tanda kutip tidak boleh memecah baris data.
  const rows: string[][] = []
  let cells: string[] = []
  let cell = ''
  let inQuote = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuote) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else { inQuote = false } }
      else { cell += ch }
      continue
    }
    if (ch === '"') { inQuote = true }
    else if (ch === ',') { cells.push(cell); cell = '' }
    else if (ch === '\r') { /* diabaikan, \n yang menandai akhir baris */ }
    else if (ch === '\n') {
      cells.push(cell); cell = ''
      if (cells.some(v => v.trim())) rows.push(cells)
      cells = []
    } else { cell += ch }
  }
  if (cell !== '' || cells.length > 0) {
    cells.push(cell)
    if (cells.some(v => v.trim())) rows.push(cells)
  }
  return rows
}

function n(s: string): number {
  if (!s) return 0
  const cleaned = s.replace(/Rp\.?\s*/gi, '').replace(/\./g, '').replace(',', '.').trim()
  return parseFloat(cleaned) || 0
}

function g(row: string[], idx: number): string {
  return (row[idx] ?? '').trim()
}

function parseDay(value: string): number {
  const text = (value ?? '').trim()
  if (!text) return 0

  // Handles date formats used across sheets:
  // - DD-MM-YYYY (sales header)
  // - MM/DD/YYYY (MTD target rows)
  // - YYYY-MM-DD
  if (text.includes('/')) {
    const parts = text.split('/')
    if (parts.length === 3) {
      const day = Number(parts[1])
      if (Number.isFinite(day) && day > 0 && day <= 31) return day
    }
  }

  if (text.includes('-')) {
    const parts = text.split('-')
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        const day = Number(parts[2])
        if (Number.isFinite(day) && day > 0 && day <= 31) return day
      }
      const day = Number(parts[0])
      if (Number.isFinite(day) && day > 0 && day <= 31) return day
    }
  }

  const match = text.match(/(\d{1,2})/)
  if (match) return Number(match[1])
  return 0
}

type DeptKind = 'zone' | 'dept'

interface DeptNodeDef {
  label: string
  kind: DeptKind
  zone: string
}

interface DeptGroupDef {
  zone: string
  start: number
  end: number
}

const DEPT_NODES: DeptNodeDef[] = [
  { label: 'Hobbies & Lifestyle (ZONA)', kind: 'zone', zone: 'Hobbies & Lifestyle' },
  { label: 'Automotive', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'LG Aquapet OL', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'Outdoor Comfort', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'Sports & Health', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'Travels, Seasonal, Baby & Kids', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'Trendy Goods', kind: 'dept', zone: 'Hobbies & Lifestyle' },
  { label: 'Home Improvement (ZONA)', kind: 'zone', zone: 'Home Improvement' },
  { label: 'Electrical', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Fans & Air Treatment', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Lighting', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Locker, Cabinet, & Racking', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Paint Ladder BM', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Plumbing & Sanitary', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Safes, Office, & Security Systems', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Tools & Hardware', kind: 'dept', zone: 'Home Improvement' },
  { label: 'Home Living (ZONA)', kind: 'zone', zone: 'Home Living' },
  { label: 'Appliances', kind: 'dept', zone: 'Home Living' },
  { label: 'Cleaning', kind: 'dept', zone: 'Home Living' },
  { label: 'Home Comfort', kind: 'dept', zone: 'Home Living' },
  { label: 'Home Storage', kind: 'dept', zone: 'Home Living' },
  { label: 'Kitchenware', kind: 'dept', zone: 'Home Living' },
]

const DEPT_GROUPS: DeptGroupDef[] = [
  { zone: 'Hobbies & Lifestyle', start: 0, end: 7 },
  { zone: 'Home Improvement', start: 7, end: 16 },
  { zone: 'Home Living', start: 16, end: 22 },
]

export interface DeptMetric {
  label: string
  kind: DeptKind
  zone: string
  value: number
  target?: number
  achievement?: number
}

export interface DeptPeriodZone {
  zone: string
  value: number
  target?: number
  achievement?: number
  departments: DeptMetric[]
}

export interface DeptPeriodData {
  date?: string
  total: number
  target?: number
  achievement?: number
  zones: DeptPeriodZone[]
  departments: DeptMetric[]
}

export interface DeptPerformanceData {
  sbd: DeptPeriodData | null
  mtd: DeptPeriodData | null
  fullMonth: DeptPeriodData | null
  trend: DeptTrendData
}

export interface DeptTrendPoint {
  date: string
  day: number
  deptValues: number[]
  deptAchievements: number[]
}

export interface DeptTrendData {
  labels: string[]
  points: DeptTrendPoint[]
}

const LEAF_DEPT_INDEXES = DEPT_NODES
  .map((node, index) => ({ node, index }))
  .filter(({ node }) => node.kind === 'dept')
  .map(({ index }) => index)

let deptPerformanceRequest: Promise<DeptPerformanceData> | null = null

async function fetchSheetRange(range: string): Promise<string[][]> {
  const url = new URL(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq`)
  url.searchParams.set('tqx', 'out:csv')
  url.searchParams.set('sheet', 'Pencapaian Dept')
  url.searchParams.set('range', range)
  url.searchParams.set('_t', String(Date.now()))

  const text = await fetchSpreadsheetText(
    url,
    `Pencapaian Dept (${range})`,
    { timeoutMs: 25_000, retries: 0 },
  )
  return parseCSV(text)
}

function buildPeriodData(date: string | undefined, values: string[], targetsByIndex?: (number | undefined)[]): DeptPeriodData {
  const departments: DeptMetric[] = DEPT_NODES.map((node, index) => {
    const value = n(values[index] ?? '')
    const target = targetsByIndex?.[index]
    return {
      label: node.label,
      kind: node.kind,
      zone: node.zone,
      value,
      target,
      achievement: target && target > 0 ? parseFloat(((value / target) * 100).toFixed(1)) : undefined,
    }
  })

  const zones: DeptPeriodZone[] = DEPT_GROUPS.map(group => {
    const zoneDepartments = departments.slice(group.start + 1, group.end)
    const zoneValue = zoneDepartments.reduce((sum, item) => sum + item.value, 0)
    // Use zone header target directly, not sum of department targets
    const zoneRow = departments[group.start]
    const zoneTarget = zoneRow?.target
    return {
      zone: group.zone,
      value: zoneValue,
      target: zoneTarget && zoneTarget > 0 ? zoneTarget : undefined,
      achievement: zoneTarget && zoneTarget > 0 ? parseFloat(((zoneValue / zoneTarget) * 100).toFixed(1)) : undefined,
      departments: zoneDepartments,
    }
  })

  const leafDepartments = departments.filter(item => item.kind !== 'zone')
  const total = leafDepartments.reduce((sum, item) => sum + item.value, 0)
  // Calculate target from zones only (not from individual departments)
  const target = zones.some(zone => typeof zone.target === 'number')
    ? zones.reduce((sum, zone) => sum + (zone.target ?? 0), 0)
    : undefined
  return {
    date,
    total,
    target,
    achievement: target && target > 0 ? parseFloat(((total / target) * 100).toFixed(1)) : undefined,
    zones,
    departments,
  }
}

function findLatestDateColumn(headerRow: string[], throughDay = 31): { index: number; date: string; day: number } | null {
  let latest: { index: number; date: string; day: number } | null = null
  for (let col = 2; col <= 32; col++) {
    const date = g(headerRow, col)
    const day = parseDay(date)
    if (!day || day > throughDay) continue
    if (!latest || day > latest.day || (day === latest.day && col > latest.index)) {
      latest = { index: col, date, day }
    }
  }
  return latest
}

function findLatestSalesDateColumn(headerRow: string[], dataRows: string[][]): { index: number; date: string; day: number } | null {
  let latest: { index: number; date: string; day: number } | null = null
  for (let col = 2; col <= 32; col++) {
    const date = g(headerRow, col)
    const day = parseDay(date)
    if (!day) continue

    let totalSales = 0
    for (let rowIndex = 0; rowIndex < DEPT_NODES.length; rowIndex++) {
      if (DEPT_NODES[rowIndex].kind === 'zone') continue
      totalSales += n(g(dataRows[rowIndex] ?? [], col))
    }

    if (totalSales > 0) {
      latest = { index: col, date, day }
    }
  }
  return latest
}

function findTodaySalesDateColumn(
  headerRow: string[],
  today: { day: number; month: number; year: number },
): { index: number; date: string; day: number } | null {
  for (let col = 2; col <= 32; col++) {
    const date = g(headerRow, col)
    if (date === '') continue

    const isoDate = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
    if (
      isoDate &&
      Number(isoDate[1]) === today.year &&
      Number(isoDate[2]) === today.month &&
      Number(isoDate[3]) === today.day
    ) {
      return { index: col, date, day: today.day }
    }

    const numericDate = date.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
    if (numericDate) {
      const first = Number(numericDate[1])
      const second = Number(numericDate[2])
      if (
        Number(numericDate[3]) === today.year &&
        ((first === today.day && second === today.month) ||
          (first === today.month && second === today.day))
      ) {
        return { index: col, date, day: today.day }
      }
    }

    const namedDate = date.match(/^(\d{1,2})-([A-Za-z]{3})(?:-(\d{4}))?$/)
    if (namedDate) {
      const month = new Map([
        ['jan', 1], ['feb', 2], ['mar', 3], ['apr', 4], ['may', 5],
        ['jun', 6], ['jul', 7], ['aug', 8], ['sep', 9], ['oct', 10],
        ['nov', 11], ['dec', 12], ['mei', 5], ['agu', 8], ['okt', 10],
        ['des', 12],
      ]).get(namedDate[2].toLowerCase())
      const year = namedDate[3] ? Number(namedDate[3]) : today.year
      if (
        Number(namedDate[1]) === today.day &&
        month === today.month &&
        year === today.year
      ) {
        return { index: col, date, day: today.day }
      }
    }
  }
  return null
}

function findRowByDay(rows: string[][], day: number): { row: string[]; date: string; day: number } | null {
  for (const row of rows) {
    const date = g(row, 19)
    if (parseDay(date) === day) {
      return { row, date, day }
    }
  }
  return null
}

function findLatestTargetRow(rows: string[][], throughDay = 31): { row: string[]; date: string; day: number } | null {
  let latest: { row: string[]; date: string; day: number } | null = null
  for (const row of rows) {
    const date = g(row, 19)
    const day = parseDay(date)
    if (!day || day > throughDay) continue
    if (!latest || day > latest.day) {
      latest = { row, date, day }
    }
  }
  return latest
}

function buildTargetValues(row: string[] | null | undefined): number[] | undefined {
  if (!row) return undefined
  const targets = DEPT_NODES.map((_, index) => n(g(row, 20 + index)))
  for (const group of DEPT_GROUPS) {
    const zoneTarget = targets[group.start]
    const departmentIndexes = Array.from(
      { length: group.end - group.start - 1 },
      (_, index) => group.start + index + 1,
    )
    const missingIndexes = departmentIndexes.filter(index => targets[index] <= 0)
    if (zoneTarget <= 0 || missingIndexes.length !== 1) continue

    const knownDepartmentTarget = departmentIndexes.reduce(
      (sum, index) => sum + (index === missingIndexes[0] ? 0 : targets[index]),
      0,
    )
    const missingTarget = zoneTarget - knownDepartmentTarget
    if (missingTarget > Math.max(1, zoneTarget * 0.005)) {
      targets[missingIndexes[0]] = missingTarget
    }
  }
  return targets
}

function buildFlatSBDTargets(row: string[] | null | undefined): number[] | undefined {
  return buildTargetValues(row)
}

function normalizeDepartmentName(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\(zona\)/g, '')
    .replace(/[^a-z0-9]/g, '')
}

export function isPencapaianDepartment(value: string): boolean {
  const normalized = normalizeDepartmentName(value)
  return DEPT_NODES.some(
    node => node.kind === 'dept' && normalizeDepartmentName(node.label) === normalized,
  )
}

function departmentNameDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
    let diagonal = previous[0]
    previous[0] = leftIndex

    for (let rightIndex = 1; rightIndex <= right.length; rightIndex++) {
      const above = previous[rightIndex]
      previous[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + 1,
        diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      )
      diagonal = above
    }
  }

  return previous[right.length]
}

function findDepartmentIndex(value: string): number {
  const normalized = normalizeDepartmentName(value)
  if (!normalized) return -1

  const canonicalNames = DEPT_NODES.map(node => normalizeDepartmentName(node.label))
  const exactIndex = canonicalNames.indexOf(normalized)
  if (exactIndex >= 0) return exactIndex

  let bestIndex = -1
  let bestDistance = 3
  let isAmbiguous = false

  for (let index = 0; index < canonicalNames.length; index++) {
    const distance = departmentNameDistance(normalized, canonicalNames[index])
    if (distance < bestDistance) {
      bestIndex = index
      bestDistance = distance
      isAmbiguous = false
    } else if (distance === bestDistance) {
      isAmbiguous = true
    }
  }

  return bestDistance <= 2 && !isAmbiguous ? bestIndex : -1
}

export function buildDeptPeriodFromSalesByDepartment(
  employees: Array<{ salesByDepartment: Record<string, number> }>,
  date?: string,
  targetPeriod?: DeptPeriodData | null,
): DeptPeriodData {
  const values = DEPT_NODES.map(() => 0)

  for (const employee of employees) {
    for (const [name, rawValue] of Object.entries(employee.salesByDepartment)) {
      const index = findDepartmentIndex(name)
      const value = Number(rawValue)
      if (
        index < 0 ||
        DEPT_NODES[index].kind !== 'dept' ||
        !Number.isFinite(value)
      ) {
        continue
      }
      values[index] += value
    }
  }

  const targets = targetPeriod
    ? DEPT_NODES.map((node) =>
        targetPeriod.departments.find(
          (department) =>
            normalizeDepartmentName(department.label) ===
            normalizeDepartmentName(node.label),
        )?.target,
      )
    : undefined

  return buildPeriodData(date, values.map(String), targets)
}

function buildFullMonthTargets(rows: string[][]): (number | undefined)[] {
  const targetsByDepartment = new Map<number, number>()
  let zoneTotalIndex = 0

  for (const row of rows) {
    const departmentName = g(row, 0)
    if (normalizeDepartmentName(departmentName) === 'total') {
      const zoneGroup = DEPT_GROUPS[zoneTotalIndex]
      if (zoneGroup) {
        targetsByDepartment.set(zoneGroup.start, n(g(row, 5)))
        zoneTotalIndex++
      }
      continue
    }

    const departmentIndex = findDepartmentIndex(departmentName)
    if (departmentIndex < 0) continue
    targetsByDepartment.set(departmentIndex, n(g(row, 5)))
  }

  return DEPT_NODES.map((_, index) => targetsByDepartment.get(index))
}

function buildDeptTrendData(sbdHeaderRow: string[], sbdDataRows: string[][], sbdTargetsByIndex?: number[]): DeptTrendData {
  const labels = LEAF_DEPT_INDEXES.map(index => DEPT_NODES[index].label)

  const points: DeptTrendPoint[] = []
  for (let col = 2; col <= 32; col++) {
    const date = g(sbdHeaderRow, col)
    const day = parseDay(date)
    if (!day) continue

    const deptValues = LEAF_DEPT_INDEXES.map(index => n(g(sbdDataRows[index] ?? [], col)))
    const totalSales = deptValues.reduce((sum, value) => sum + value, 0)
    if (totalSales <= 0) continue

    const targetsByIndex = sbdTargetsByIndex
    const deptAchievements = LEAF_DEPT_INDEXES.map((index, leafIndex) => {
      const target = targetsByIndex?.[index] ?? 0
      if (target <= 0) return 0
      const value = deptValues[leafIndex]
      return parseFloat(((value / target) * 100).toFixed(1))
    })

    points.push({ date, day, deptValues, deptAchievements })
  }

  return { labels, points }
}

async function loadPencapaianDept(): Promise<DeptPerformanceData> {
  const [salesRange, targetRange, fullMonthDepartmentTargets] = await Promise.all([
    fetchSheetRange('M76:AS98'),
    fetchSheetRange('U3:AR33'),
    fetchSheetRange('M4:R28'),
  ])
  if (salesRange.length < 23) return { sbd: null, mtd: null, fullMonth: null, trend: { labels: [], points: [] } }

  // Row 76 contains dates in N:AR; rows 77:98 contain names in M and sales in N:AS.
  // Prefix columns to preserve the existing zero-based column indexes used below.
  const sbdHeaderRow = ['', '', ...(salesRange[0] ?? []).slice(1)]
  const sbdDataRows = salesRange.slice(1, 23).map(row => ['', row[0] ?? '', ...row.slice(1)])
  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date())
  const todayDay = dateParts.find(part => part.type === 'day')?.value ?? ''
  const todayMonth = dateParts.find(part => part.type === 'month')?.value ?? ''
  const todayYear = dateParts.find(part => part.type === 'year')?.value ?? ''
  const todayDate = {
    day: Number(todayDay),
    month: Number(todayMonth),
    year: Number(todayYear),
  }
  const todayFormatted = `${todayDay}-${todayMonth}-${todayYear}`
  const sbdDateInfo = findTodaySalesDateColumn(sbdHeaderRow, todayDate)
  const latestSalesDateInfo = findLatestSalesDateColumn(sbdHeaderRow, sbdDataRows)
  const yesterdayDay = Number(todayDay) - 1
  const mtdSalesDateInfo = yesterdayDay > 0
    ? findLatestDateColumn(sbdHeaderRow, yesterdayDay)
    : null

  const mtdDateRows = targetRange.map(row => [...Array(18).fill(''), ...row])
  const latestTargetRow = yesterdayDay > 0
    ? findRowByDay(mtdDateRows, yesterdayDay) ?? findLatestTargetRow(mtdDateRows, yesterdayDay)
    : null

  // SBD uses the fixed target from day 1; later target rows are cumulative MTD targets.
  const sbdFlatTargetRow = findRowByDay(mtdDateRows, 1)?.row ?? mtdDateRows[0] ?? null
  const sbdTargetValues = buildFlatSBDTargets(sbdFlatTargetRow)
  const mtdTargetValues = buildTargetValues(latestTargetRow?.row)
  const trend = buildDeptTrendData(sbdHeaderRow, sbdDataRows, sbdTargetValues)
  
  let sbdValues = sbdDateInfo
    ? sbdDataRows.map(row => g(row, sbdDateInfo.index))
    : DEPT_NODES.map(() => '0')

  if (sbdValues.every(value => n(value) === 0)) {
    const sidRows = await fetchBestProductRows(true)
    const sidReport = buildBestProductReport(sidRows, 'sbd')
    if (sidReport.transactionCount > 0) {
      const salesByDepartment = new Map(
        sidReport.departments.map(department => [
          normalizeDepartmentName(department.name),
          department.totalValue,
        ]),
      )
      sbdValues = DEPT_NODES.map(node =>
        String(salesByDepartment.get(normalizeDepartmentName(node.label)) ?? 0),
      )
    }
  }

  const sbd = buildPeriodData(todayFormatted, sbdValues, sbdTargetValues)

  const mtdCumulativeValues = mtdSalesDateInfo
    ? DEPT_NODES.map((_, deptIndex) => {
        let total = 0
        for (let col = 2; col <= mtdSalesDateInfo.index; col++) {
          total += n(g(sbdDataRows[deptIndex] ?? [], col))
        }
        return String(total)
      })
    : DEPT_NODES.map(() => '0')

  const mtd = latestTargetRow
    ? buildPeriodData(
        latestTargetRow.date,
        mtdCumulativeValues,
        mtdTargetValues,
      )
    : null

  const fullMonth = latestSalesDateInfo
    ? buildPeriodData(
        todayFormatted,
        DEPT_NODES.map((_, deptIndex) => {
          let total = 0
          for (let col = 2; col <= latestSalesDateInfo.index; col++) {
            total += n(g(sbdDataRows[deptIndex] ?? [], col))
          }
          return String(total)
        }),
        buildFullMonthTargets(fullMonthDepartmentTargets),
      )
    : null

  return { sbd, mtd, fullMonth, trend }
}

export function fetchPencapaianDept(): Promise<DeptPerformanceData> {
  if (!deptPerformanceRequest) {
    deptPerformanceRequest = loadPencapaianDept().finally(() => {
      deptPerformanceRequest = null
    })
  }
  return deptPerformanceRequest
}

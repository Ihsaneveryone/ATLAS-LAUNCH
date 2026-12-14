import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildDeptPeriodFromSalesByDepartment,
  fetchPencapaianDept,
} from './deptApi'

function csvResponse(text: string) {
  return new Response(text, { status: 200, headers: { 'Content-Type': 'text/csv' } })
}

describe('fetchPencapaianDept', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('uses today SID sales by department when the department sheet is stale', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 7, 12))

    const dateHeader = Array(33).fill('')
    for (let day = 1; day <= 31; day++) {
      dateHeader[day] = `${String(day).padStart(2, '0')}-10-2026`
    }

    const departmentRows = Array.from({ length: 22 }, (_, index) => {
      const row = Array(33).fill('')
      row[0] = `Department ${index}`
      if (index === 1) row[6] = '250'
      return row
    })
    const salesRange = [dateHeader, ...departmentRows]
      .map(row => row.join(','))
      .join('\n')

    const targetRows = Array.from({ length: 31 }, (_, index) => {
      const row = Array(24).fill('')
      row[1] = `10/${String(index + 1).padStart(2, '0')}/2026`
      if (index === 0) {
        row[2] = '700'
        row[3] = '100'
      }
      return row.join(',')
    }).join('\n')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.searchParams.get('gid') === '1092675108') {
        return csvResponse([
          'NIK,NAMA,,RECEIPT NO,ARTIKEL,DESKRIPSI,KODE,QTY,I,J,K,TOTAL VALUE,,TANGGAL,SUBKATEGORI',
          '123702,Sales User,,R1,SKU1,Desc,Code,1,,,,250,,07/10/2026,Appliances',
        ].join('\n'))
      }

      const range = url.searchParams.get('range') ?? ''
      if (range === 'M76:AS98') return csvResponse(salesRange)
      if (range === 'U3:AR33') return csvResponse(targetRows)
      return csvResponse('')
    }))

    const result = await fetchPencapaianDept()

    const sbdAutomotive = result.sbd?.departments.find(
      department => department.label === 'Automotive',
    )
    const sbdAppliances = result.sbd?.departments.find(
      department => department.label === 'Appliances',
    )
    expect(sbdAutomotive?.value).toBe(0)
    expect(sbdAppliances?.value).toBe(250)
    expect(sbdAutomotive?.target).toBe(100)
    expect(result.sbd?.zones.find(zone => zone.zone === 'Hobbies & Lifestyle')?.target).toBe(700)
    expect(
      result.mtd?.departments.find(department => department.label === 'Automotive')?.value,
    ).toBe(250)
  })

  it('reads department names, dates, and sales from the configured sheet ranges', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 7, 12))

    const dateHeader = Array(33).fill('')
    for (let day = 1; day <= 31; day++) dateHeader[day] = `${String(day).padStart(2, '0')}-10-2026`

    const departmentRows = Array.from({ length: 22 }, (_, index) => {
      const row = Array(33).fill('')
      row[0] = index === 0 ? 'HOBBIES & LIFESTYLE' : `Department ${index}`
      if (index === 1) {
        for (let day = 1; day <= 7; day++) row[day] = String(day)
      }
      return row
    })
    const salesRange = [dateHeader, ...departmentRows].map(row => row.join(',')).join('\n')

    const targetRows = Array.from({ length: 31 }, (_, index) => {
      const day = index + 1
      const row = Array(24).fill('')
      row[1] = `10/${String(index + 1).padStart(2, '0')}/2026`
      row[2] = String(day * 700)
      row[9] = String(day * 800)
      row[18] = String(day * 500)
      for (const targetIndex of [
        ...Array.from({ length: 6 }, (_, item) => item + 3),
        ...Array.from({ length: 8 }, (_, item) => item + 10),
        ...Array.from({ length: 4 }, (_, item) => item + 19),
      ]) {
        row[targetIndex] = String(day * 100)
      }
      return row.join(',')
    }).join('\n')
    const fullMonthDepartmentTargets = Array.from({ length: 25 }, (_, index) => {
      const row = Array(6).fill('')
      row[0] = [
        'Total',
        'Automotve',
        'LG Aquapet O.L.',
        'Outdoor Comfort',
        'Sports & Health',
        'Travels, Seasonal, Baby & Kids',
        'Trendy Goods',
        'Total',
        'Electrical',
        'Fans & Air Treatment',
        'Lighting',
        'Locker, Cabinet, & Racking',
        'Paint Ladder BM',
        'Plumbing & Sanitary',
        'Safes, Office, & Security Systems',
        'Tools & Hardware',
        'Total',
        'Appliances',
        'Cleaning',
        'Home Comfort',
        'Home Storage',
        'Kitchenware',
      ][index] ?? `Extra ${index}`
      row[5] = String(9000 + index)
      return row.join(',')
    }).join('\n')

    const requestedRanges: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const range = new URL(String(input)).searchParams.get('range') ?? ''
      requestedRanges.push(range)
      if (range === 'M76:AS98') return csvResponse(salesRange)
      if (range === 'U3:AR33') return csvResponse(targetRows)
      if (range === 'M4:R28') return csvResponse(fullMonthDepartmentTargets)
      return csvResponse('')
    }))

    const result = await fetchPencapaianDept()

    expect(requestedRanges).toEqual(expect.arrayContaining(['M76:AS98', 'U3:AR33', 'M4:R28']))
    expect(result.sbd?.total).toBe(7)
    expect(result.sbd?.departments.find(department => department.label === 'Automotive')?.value).toBe(7)
    expect(result.sbd?.departments.find(department => department.label === 'Automotive')?.achievement).toBe(7)
    expect(result.sbd?.departments.filter(department => department.kind === 'dept').map(department => department.label)).toEqual([
      'Automotive',
      'LG Aquapet OL',
      'Outdoor Comfort',
      'Sports & Health',
      'Travels, Seasonal, Baby & Kids',
      'Trendy Goods',
      'Electrical',
      'Fans & Air Treatment',
      'Lighting',
      'Locker, Cabinet, & Racking',
      'Paint Ladder BM',
      'Plumbing & Sanitary',
      'Safes, Office, & Security Systems',
      'Tools & Hardware',
      'Appliances',
      'Cleaning',
      'Home Comfort',
      'Home Storage',
      'Kitchenware',
    ])
    expect(result.sbd?.zones.find(zone => zone.zone === 'Hobbies & Lifestyle')?.target).toBe(700)
    expect(result.sbd?.zones.find(zone => zone.zone === 'Hobbies & Lifestyle')?.achievement).toBe(1)
    expect(result.sbd?.zones.find(zone => zone.zone === 'Home Improvement')?.target).toBe(800)
    expect(result.sbd?.zones.find(zone => zone.zone === 'Home Living')?.target).toBe(500)
    expect(result.sbd?.departments.at(-1)?.target).toBe(100)
    expect(result.sbd?.departments.at(-1)?.achievement).toBe(0)
    expect(result.mtd?.date).toBe('10/06/2026')
    expect(result.mtd?.total).toBe(21)
    expect(result.mtd?.departments.find(department => department.label === 'Automotive')?.value).toBe(21)
    expect(result.mtd?.departments.find(department => department.label === 'Automotive')?.achievement).toBe(3.5)
    expect(result.mtd?.departments.at(-1)?.target).toBe(600)
    expect(result.mtd?.departments.at(-1)?.achievement).toBe(0)
    expect(result.mtd?.zones.find(zone => zone.zone === 'Hobbies & Lifestyle')?.target).toBe(4200)
    expect(result.fullMonth?.departments.find(department => department.label === 'Automotive')?.target).toBe(9001)
    expect(result.fullMonth?.departments.find(department => department.label === 'LG Aquapet OL')?.target).toBe(9002)
    expect(result.fullMonth?.departments.find(department => department.label === 'Automotive')?.value).toBe(28)
    expect(result.fullMonth?.zones.map(zone => zone.target)).toEqual([9000, 9007, 9016])
    expect(result.fullMonth?.zones.find(zone => zone.zone === 'Home Improvement')?.value).toBe(0)
    expect(result.trend.labels).toContain('Automotive')
    expect(result.trend.points.at(-1)).toMatchObject({ date: '07-10-2026', day: 7 })
  })

  it('matches today sales when the SBD date header uses a US-formatted date', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 7, 12))

    const dateHeader = Array(33).fill('')
    dateHeader[7] = '10/7/2026'
    const departmentRows = Array.from({ length: 22 }, (_, index) => {
      const row = Array(33).fill('')
      row[0] = `Department ${index}`
      if (index === 1) row[7] = '250'
      return row
    })
    const salesRange = [dateHeader, ...departmentRows]
      .map(row => row.join(','))
      .join('\n')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const range = new URL(String(input)).searchParams.get('range') ?? ''
      if (range === 'M76:AS98') return csvResponse(salesRange)
      return csvResponse('')
    }))

    const result = await fetchPencapaianDept()

    expect(
      result.sbd?.departments.find(department => department.label === 'Automotive')?.value,
    ).toBe(250)
  })
})

describe('buildDeptPeriodFromSalesByDepartment', () => {
  it('aggregates employee department sales into department and zone totals', () => {
    const result = buildDeptPeriodFromSalesByDepartment(
      [
        {
          salesByDepartment: {
            Automotive: 200,
            Electrical: 75,
            Appliances: 125,
            Unknown: 999,
          },
        },
        { salesByDepartment: { Automotve: 50, Electrical: 25 } },
      ],
      '14-12-2026',
    )

    expect(result.total).toBe(475)
    expect(result.departments.find(item => item.label === 'Automotive')?.value).toBe(250)
    expect(result.zones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ zone: 'Hobbies & Lifestyle', value: 250 }),
        expect.objectContaining({ zone: 'Home Improvement', value: 100 }),
        expect.objectContaining({ zone: 'Home Living', value: 125 }),
      ]),
    )
  })
})

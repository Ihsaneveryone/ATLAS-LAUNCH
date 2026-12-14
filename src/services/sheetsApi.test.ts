import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildTodayPerf, buildMTDPerf, fetchProteksiPeriod, fetchProteksiRankings, fetchUsers, type DailySalesRow, type MTDRow } from './sheetsApi'
import { niksMatch, getNikVariants, canonicalNik, isValidNikFormat } from './nik'
import { managerDepartments } from './supervisorPerformance'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchUsers supervisor columns', () => {
  it('recovers all manager departments when CSV export omits the leading sheet row', async () => {
    const departments = [
      'Electrical',
      'Fans & Air Treatment',
      'Lighting',
      'Paint Ladder BM',
      'Plumbing & Sanitary',
      'LOCKER, CABINET, & RACKING',
      'SAFES, OFFICE, & SECURITY SYSTEMS',
      'TOOLS & HARDWARE',
    ]
    const managerNikRanges = new Set(
      departments.map((_, index) => `M${index + 4}:M${index + 4}`),
    )

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      const range = url.searchParams.get('range')
      if (range && managerNikRanges.has(range)) {
        return new Response('"060836"', { status: 200 })
      }

      return new Response([
        'NIK,NAMA,ROLE,JOBTITLE,PASSWORD,DEPT,ZONA,H,NIK SUPERVISOR,J,DEPT SUPERVISOR,NIK SUPERVISOR DEPT,MANAJER',
        '201001,Advisor,user,Advisor,pw,Cleaning,Zone,,I01902,,Cleaning,101902,191924',
        ...departments.map((department, index) => [
          `20100${index + 2}`,
          `Employee ${index + 2}`,
          'user',
          'Advisor',
          'pw',
          '',
          '',
          '',
          'I01902',
          '',
          `"${department.replace(/"/g, '""')}"`,
          '101902',
          '',
        ].join(',')),
      ].join('\n'), { status: 200 })
    }))

    const users = await fetchUsers()
    const user = users[0]

    expect(user).toMatchObject({
      nik: '201001',
      supervisorNik: 'I01902',
      supervisorDepartment: 'Cleaning',
      departmentSupervisorNik: '101902',
    })
    expect(managerDepartments(users, {
      nik: '060836',
      nama: 'Manager',
      role: 'user',
      jobTitle: 'Manajer',
      password: '',
    })).toEqual(departments)
  })
})

describe('fetchProteksiRankings', () => {
  it('reports a clear timeout when the Proteksi sheet request is aborted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('signal is aborted without reason', 'AbortError')
      }),
    )

    await expect(fetchProteksiRankings()).rejects.toThrow(
      'Timeout membaca sheet "PROTEKSI" setelah 25 detik.',
    )
  })

  it('requests only the period columns and sorts each result by percentage', async () => {
    const row = (
      nama: string,
      jobTitle: string,
      percentage: string,
    ) => {
      const values = Array.from({ length: 10 }, () => '')
      values[0] = '123456'
      values[1] = nama
      values[2] = jobTitle
      values[9] = percentage
      return values
    }

    const toCsv = (rows: string[][]) => rows
      .map((values) =>
        values
          .map((value) =>
            /[",\n]/.test(value)
              ? `"${value.replace(/"/g, '""')}"`
              : value,
          )
          .join(','),
      )
      .join('\n')

    const todayCsv = toCsv([
      row('Advisor rendah', 'ADVISOR', '20,00%'),
      row('Kasir', 'KASIR', ''),
      row('Advisor tinggi', 'ADVISOR', '66,67%'),
    ])
    const mtdCsv = toCsv([
      row('Advisor MTD rendah', 'ADVISOR', '25,00%'),
      row('Kasir MTD', 'KASIR', ''),
      row('Advisor MTD tinggi', 'ADVISOR', '70,00%'),
    ])

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input))
        return new Response(
          url.searchParams.get('tq')?.startsWith('select A,')
            ? todayCsv
            : mtdCsv,
          { status: 200 },
        )
      }),
    )

    const rankings = await fetchProteksiRankings()

    const requests = vi.mocked(fetch).mock.calls.map(([input]) => new URL(String(input)))
    expect(requests).toHaveLength(2)
    expect(requests.map((url) => url.searchParams.get('tq'))).toEqual([
      'select A,B,C,D,E,F,G,H,I,J where A is not null or B is not null or C is not null',
      'select M,N,O,P,Q,R,S,T,U,V where M is not null or N is not null or O is not null',
    ])
    expect(rankings.today.headers).toEqual([
      'NIK',
      'NAMA',
      'JOB TITLE',
      'TRX ALL',
      'TRX OFFLINE',
      'VALUE',
      'PRODUK > 300RB (OFFLINE)',
      'PROTEKSI',
      'PROTEKSI DARI ONLINE',
      'CR PROTEKSI',
    ])
    expect(rankings.today.rows.map((item) => item.values[1])).toEqual([
      'Advisor tinggi',
      'Advisor rendah',
      'Kasir',
    ])
    expect(rankings.today.rows.map((item) => item.percentage)).toEqual([
      66.67,
      20,
      0,
    ])
    expect(rankings.mtd.rows.map((item) => item.values[1])).toEqual([
      'Advisor MTD tinggi',
      'Advisor MTD rendah',
      'Kasir MTD',
    ])
    expect(rankings.today.rows[2].isKasir).toBe(true)
    expect(rankings.mtd.rows[2].isKasir).toBe(true)
  })

  it('deduplicates concurrent requests for the same period', async () => {
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await Promise.all([
      fetchProteksiPeriod('today'),
      fetchProteksiPeriod('today'),
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('NIK matching', () => {
  it('getNikVariants should handle I01902 format correctly', () => {
    const variants = getNikVariants('I01902')
    expect(variants).toContain('I01902')
    expect(variants).toContain('101902')
    expect(variants).toContain('01902')
  })

  it('getNikVariants should handle 101902 format correctly', () => {
    const variants = getNikVariants('101902')
    expect(variants).toContain('101902')
    expect(variants).toContain('01902')
  })

  it('niksMatch should match I01902 with 101902', () => {
    expect(niksMatch('I01902', '101902')).toBe(true)
    expect(niksMatch('101902', 'I01902')).toBe(true)
  })

  it('stores the I-prefix variant for 6-digit NIKs so mixed exports still match', () => {
    const variants = getNikVariants('191924')
    expect(variants).toContain('191924')
    expect(variants).toContain('I91924')
    expect(niksMatch('191924', 'I91924')).toBe(true)
  })

  it('normalizes legacy and 6-digit I-prefixed NIKs without changing existing formats', () => {
    expect(canonicalNik('I01902')).toBe('101902')
    expect(canonicalNik('I91924')).toBe('191924')
    expect(canonicalNik('I152535')).toBe('152535')
    expect(niksMatch('I152535', '152535')).toBe(true)
    expect(isValidNikFormat('I152535')).toBe(true)
    expect(isValidNikFormat('I1234567')).toBe(false)
  })

  it('uses the matching row when the current NIK uses an alternate format', () => {
    const rows: DailySalesRow[] = [
      {
        nik: '999999',
        nama: 'Other',
        jobTitle: 'Sales',
        totalSales: 100_000,
        targetSales: 200_000,
        transaksi: 1,
        qtyItem: 1,
        aur: 100_000,
        upt: 1,
        basketSize: 100_000,
        proteksi: 0,
        instantUpgrade: 0,
        newMember: 0,
      },
      {
        nik: '101902',
        nama: 'GWEN MALIKA',
        jobTitle: 'Sales',
        totalSales: 300_000,
        targetSales: 600_000,
        transaksi: 3,
        qtyItem: 3,
        aur: 100_000,
        upt: 1,
        basketSize: 100_000,
        proteksi: 0,
        instantUpgrade: 0,
        newMember: 0,
      },
    ]

    const perf = buildTodayPerf(rows, 'I01902')

    expect(perf.actual).toBe(300_000)
    expect(perf.target).toBe(600_000)
  })

  it('does not show another employee sales when the requested NIK is absent', () => {
    const dailyRows: DailySalesRow[] = [{
      nik: '999999',
      nama: 'Other',
      jobTitle: 'Sales',
      totalSales: 100_000,
      targetSales: 200_000,
      transaksi: 1,
      qtyItem: 1,
      aur: 100_000,
      upt: 1,
      basketSize: 100_000,
      proteksi: 0,
      instantUpgrade: 0,
      newMember: 0,
    }]
    const mtdRows: MTDRow[] = [{
      nik: '999999',
      nama: 'Other',
      jobTitle: 'Sales',
      sales: 100_000,
      target: 200_000,
      transaksi: 1,
      basketSize: 100_000,
      proteksi: 0,
      newMember: 0,
      instantUpgrade: 0,
      total5Strategy: 0,
      offCuti: 0,
    }]

    expect(buildTodayPerf(dailyRows, '152535').actual).toBe(0)
    expect(buildMTDPerf(mtdRows, '152535').actual).toBe(0)
  })

  it('uses the matching MTD row when the current NIK uses an alternate format', () => {
    const rows: MTDRow[] = [
      {
        nik: '999999',
        nama: 'Other',
        jobTitle: 'Sales',
        sales: 100_000,
        target: 200_000,
        transaksi: 1,
        basketSize: 100_000,
        proteksi: 0,
        newMember: 0,
        instantUpgrade: 0,
        total5Strategy: 0,
        offCuti: 0,
      },
      {
        nik: '101902',
        nama: 'GWEN MALIKA',
        jobTitle: 'Sales',
        sales: 300_000,
        target: 600_000,
        transaksi: 3,
        basketSize: 100_000,
        proteksi: 0,
        newMember: 0,
        instantUpgrade: 0,
        total5Strategy: 0,
        offCuti: 0,
      },
    ]

    const perf = buildMTDPerf(rows, 'I01902', '01/07/2026', '31/07/2026')

    expect(perf.actual).toBe(300_000)
    expect(perf.target).toBe(600_000)
  })
})

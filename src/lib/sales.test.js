import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SALES_CSV_COLUMNS,
  SOLD_VIA_OPTIONS,
  getSoldViaLabel,
  buildSalesCsv,
  formatManilaDateTime,
  formatPeso,
  getManilaMonthStart,
  getManilaMonthLabel,
  getSalesExportFileName,
  ALL_TIME,
  describeMonthComparison,
  getManilaMonthKey,
  getMonthLabel,
  getPeriodLabel,
  getPreviousMonthKey,
  getSalesInPeriod,
  summarizeSales,
  summarizeSalesByMonth,
  summarizeSoldVia,
  toCsvCell,
} from './sales.js'

test('summarizeSalesByMonth groups by Manila month, newest first', () => {
  const rows = summarizeSalesByMonth([
    // Dec 1, 00:30 Manila (still Nov 30 in UTC): December.
    { sold_at: '2026-11-30T16:30:00Z', quantity: 2, unit_price: '250.00' },
    // Nov 30, 23:59 Manila: November.
    { sold_at: '2026-11-30T15:59:00Z', quantity: 1, unit_price: 99.5 },
    { sold_at: '2026-12-12T09:00:00+00:00', quantity: 1, unit_price: 100 },
    // Jan 1, 2027 in Manila while UTC is still in 2026.
    { sold_at: '2026-12-31T17:00:00Z', quantity: 3, unit_price: 10 },
    // An older year sorts after the newer months.
    { sold_at: '2025-12-15T04:00:00Z', quantity: 1, unit_price: 50 },
    { sold_at: 'not a date', quantity: 9, unit_price: 9 },
  ])

  assert.deepEqual(rows, [
    { key: '2027-01', label: 'January 2027', count: 1, units: 3, total: 30 },
    { key: '2026-12', label: 'December 2026', count: 2, units: 3, total: 600 },
    { key: '2026-11', label: 'November 2026', count: 1, units: 1, total: 99.5 },
    { key: '2025-12', label: 'December 2025', count: 1, units: 1, total: 50 },
  ])
  assert.deepEqual(summarizeSalesByMonth([]), [])
})

test('getManilaMonthKey uses the Manila calendar month', () => {
  // Dec 1, 00:00 Manila is still Nov 30 in UTC.
  assert.equal(getManilaMonthKey('2026-11-30T16:00:00Z'), '2026-12')
  assert.equal(getManilaMonthKey('2026-11-30T15:59:00Z'), '2026-11')
  assert.equal(getManilaMonthKey('2026-12-31T17:00:00Z'), '2027-01')
  assert.equal(getManilaMonthKey('not a date'), null)
})

test('month keys give labels and the previous month', () => {
  assert.equal(getMonthLabel('2026-12'), 'December 2026')
  assert.equal(getPreviousMonthKey('2026-12'), '2026-11')
  assert.equal(getPreviousMonthKey('2026-10'), '2026-09')
  assert.equal(getPreviousMonthKey('2027-01'), '2026-12')
  assert.equal(getPeriodLabel(ALL_TIME), 'All time')
  assert.equal(getPeriodLabel('2026-11'), 'November 2026')
})

test('getSalesInPeriod keeps the sales of one Manila month', () => {
  const sales = [
    // Dec 1, 00:00 Manila: December.
    { id: 'a', sold_at: '2026-11-30T16:00:00Z' },
    // Nov 30, 23:59 Manila: November.
    { id: 'b', sold_at: '2026-11-30T15:59:00Z' },
    { id: 'c', sold_at: '2026-12-12T09:00:00+00:00' },
    // December of another year is not this December.
    { id: 'd', sold_at: '2025-12-12T09:00:00Z' },
    { id: 'e', sold_at: 'not a date' },
  ]
  const ids = (period) =>
    getSalesInPeriod(sales, period).map((sale) => sale.id)

  assert.deepEqual(ids('2026-12'), ['a', 'c'])
  assert.deepEqual(ids('2026-11'), ['b'])
  assert.deepEqual(ids('2026-10'), [])
  assert.deepEqual(ids(ALL_TIME), ['a', 'b', 'c', 'd', 'e'])
})

test('describeMonthComparison compares revenue with the month before', () => {
  const sales = [
    { sold_at: '2026-12-05T04:00:00Z', quantity: 2, unit_price: 500 },
    { sold_at: '2026-11-30T16:30:00Z', quantity: 1, unit_price: 250 },
    { sold_at: '2026-11-10T04:00:00Z', quantity: 1, unit_price: 750 },
    { sold_at: '2026-10-10T04:00:00Z', quantity: 1, unit_price: 1000.5 },
  ]

  assert.deepEqual(describeMonthComparison(sales, '2026-12'), {
    text: '+₱500 vs November',
    direction: 'up',
  })
  assert.deepEqual(describeMonthComparison(sales, '2026-11'), {
    text: '-₱250.5 vs October',
    direction: 'down',
  })
  assert.deepEqual(describeMonthComparison(sales, '2026-10'), {
    text: 'No sales in September',
    direction: 'none',
  })
})

test('describeMonthComparison handles a tie and the turn of the year', () => {
  const sales = [
    { sold_at: '2026-12-05T04:00:00Z', quantity: 1, unit_price: 0.1 },
    { sold_at: '2026-12-06T04:00:00Z', quantity: 1, unit_price: 0.2 },
    { sold_at: '2027-01-05T04:00:00Z', quantity: 1, unit_price: 0.3 },
  ]

  assert.deepEqual(describeMonthComparison(sales, '2027-01'), {
    text: 'Same as December 2026',
    direction: 'same',
  })
  assert.equal(
    describeMonthComparison([], '2027-01').text,
    'No sales in December 2026'
  )
})

test('summarizeSoldVia counts sales per channel and hides empty ones', () => {
  const summary = summarizeSoldVia([
    { sold_via: 'marketplace', quantity: 3 },
    { sold_via: 'in_person' },
    { sold_via: 'marketplace' },
    { sold_via: null },
    { sold_via: 'unknown' },
  ])

  assert.deepEqual(
    summary.map(({ label, count }) => [label, count]),
    [
      ['Marketplace', 2],
      ['In person', 1],
      ['Not specified', 2],
    ]
  )
})

test('summarizeSoldVia lists every channel at zero when there are no sales', () => {
  assert.deepEqual(
    summarizeSoldVia([]).map(({ label, count }) => [label, count]),
    [
      ['Marketplace', 0],
      ['Messenger', 0],
      ['In person', 0],
      ['Other', 0],
      ['Not specified', 0],
    ]
  )
})

test('formatManilaDateTime writes a sortable Manila date and time', () => {
  assert.equal(formatManilaDateTime('2026-11-30T16:05:00Z'), '2026-12-01 00:05')
  assert.equal(formatManilaDateTime('2026-12-13T06:30:00+00:00'), '2026-12-13 14:30')
  assert.equal(formatManilaDateTime('not a date'), '')
})

test('getSalesExportFileName uses the Manila date', () => {
  assert.equal(
    getSalesExportFileName(new Date('2026-12-13T17:00:00Z')),
    'lovelyn-it-sales-2026-12-14.csv'
  )
  assert.equal(
    getSalesExportFileName(new Date('2026-12-13T17:00:00Z'), ALL_TIME),
    'lovelyn-it-sales-2026-12-14.csv'
  )
  assert.equal(
    getSalesExportFileName(new Date('2026-12-13T17:00:00Z'), '2026-11'),
    'lovelyn-it-sales-2026-11.csv'
  )
})

test('toCsvCell quotes commas, quotes and line breaks', () => {
  assert.equal(toCsvCell('Plain bag'), 'Plain bag')
  assert.equal(toCsvCell('Bag, red'), '"Bag, red"')
  assert.equal(toCsvCell('The "Maurice" bag'), '"The ""Maurice"" bag"')
  assert.equal(toCsvCell('Line one\nline two'), '"Line one\nline two"')
  assert.equal(toCsvCell(null), '')
  assert.equal(toCsvCell(250.5), '250.5')
})

test('toCsvCell stops spreadsheets running text as a formula', () => {
  assert.equal(toCsvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"')
  assert.equal(toCsvCell('+63 912 345 6789'), "'+63 912 345 6789")
  assert.equal(toCsvCell('-discount'), "'-discount")
  assert.equal(toCsvCell('@buyer'), "'@buyer")
  // Numbers are left alone.
  assert.equal(toCsvCell(-5), '-5')
})

test('buildSalesCsv writes a BOM, a header and one row per sale', () => {
  const csv = buildSalesCsv([
    {
      sold_at: '2026-12-12T09:00:00+00:00',
      product_name: 'Feelin Fresh Round Tote Bag',
      variant_label: null,
      quantity: 2,
      unit_price: '250.00',
      used_reserved_stock: true,
      note: 'Paid via GCash, picked up',
      sold_via: 'in_person',
    },
    {
      sold_at: '2026-12-01T01:00:00+00:00',
      product_name: 'Older sale',
      variant_label: 'M',
      quantity: 1,
      unit_price: 100,
      used_reserved_stock: false,
      note: null,
      sold_via: null,
    },
  ])

  assert.ok(csv.startsWith('\uFEFF'))

  const lines = csv.slice(1).split('\r\n')

  assert.equal(lines[0], SALES_CSV_COLUMNS.join(','))
  assert.equal(
    lines[1],
    '2026-12-12 17:00,Feelin Fresh Round Tote Bag,,2,250,500,In person,Yes,"Paid via GCash, picked up"'
  )
  // A sale recorded before Sold via existed leaves that cell empty.
  assert.equal(lines[2], '2026-12-01 09:00,Older sale,M,1,100,100,,No,')
  assert.equal(lines[3], '')
  assert.equal(lines.length, 4)
})

test('getSoldViaLabel names each channel and leaves unknown ones blank', () => {
  assert.equal(getSoldViaLabel('marketplace'), 'Marketplace')
  assert.equal(getSoldViaLabel('in_person'), 'In person')
  assert.equal(getSoldViaLabel(null), '')
  assert.equal(getSoldViaLabel('tiktok'), '')
})

test('SOLD_VIA_OPTIONS matches the database check constraint', async () => {
  const { readFile } = await import('node:fs/promises')
  const sql = await readFile(
    new URL(
      '../../supabase/migrations/202612130001_sales_sold_via.sql',
      import.meta.url
    ),
    'utf8'
  )
  const constraint = sql.match(/check \(sold_via in \(([^)]*)\)\)/)

  assert.ok(constraint, 'constraint not found in the migration')
  assert.deepEqual(
    constraint[1].split(',').map((value) => value.trim().replace(/'/g, '')),
    SOLD_VIA_OPTIONS.map((option) => option.value)
  )
})

test('getManilaMonthStart returns midnight on the 1st, Manila time', () => {
  assert.equal(
    getManilaMonthStart(new Date('2026-12-13T05:00:00Z')).toISOString(),
    // Dec 1, 00:00 in Manila is Nov 30, 16:00 UTC.
    '2026-11-30T16:00:00.000Z'
  )
})

test('getManilaMonthStart uses Manila dates near the month boundary', () => {
  // Nov 30, 23:30 in Manila is still November.
  assert.equal(
    getManilaMonthStart(new Date('2026-11-30T15:30:00Z')).toISOString(),
    '2026-10-31T16:00:00.000Z'
  )
  // Dec 1, 00:30 in Manila (still Nov 30 in UTC) is already December.
  assert.equal(
    getManilaMonthStart(new Date('2026-11-30T16:30:00Z')).toISOString(),
    '2026-11-30T16:00:00.000Z'
  )
  // New Year in Manila while UTC is still in December.
  assert.equal(
    getManilaMonthStart(new Date('2026-12-31T17:00:00Z')).toISOString(),
    '2026-12-31T16:00:00.000Z'
  )
  assert.equal(getManilaMonthLabel(new Date('2026-11-30T16:30:00Z')), 'December')
})

test('summarizeSales counts sales, units and the peso total', () => {
  assert.deepEqual(
    summarizeSales([
      { quantity: 2, unit_price: '250.00' },
      { quantity: 1, unit_price: 99.5 },
    ]),
    { count: 2, units: 3, total: 599.5 }
  )
  assert.deepEqual(summarizeSales([]), { count: 0, units: 0, total: 0 })
})

test('formatPeso formats whole pesos and optional cents', () => {
  assert.equal(formatPeso(48300), '₱48,300')
  assert.equal(formatPeso(599.5), '₱599.5')
  assert.equal(formatPeso(599.5, { cents: true }), '₱599.50')
  assert.equal(formatPeso(null), '₱0')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SALES_CSV_COLUMNS,
  buildSalesCsv,
  formatManilaDateTime,
  formatPeso,
  getManilaMonthStart,
  getManilaMonthLabel,
  getSalesExportFileName,
  getSalesThisMonth,
  summarizeSales,
  toCsvCell,
} from './sales.js'

test('getSalesThisMonth keeps sales from the 1st of the Manila month', () => {
  const now = new Date('2026-12-13T05:00:00Z')
  const sales = [
    // Dec 1, 00:00 Manila: counts.
    { id: 'a', sold_at: '2026-11-30T16:00:00Z' },
    // Nov 30, 23:59 Manila: last month.
    { id: 'b', sold_at: '2026-11-30T15:59:00Z' },
    { id: 'c', sold_at: '2026-12-12T09:00:00+00:00' },
  ]

  assert.deepEqual(
    getSalesThisMonth(sales, now).map((sale) => sale.id),
    ['a', 'c']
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
    },
  ])

  assert.ok(csv.startsWith('\uFEFF'))

  const lines = csv.slice(1).split('\r\n')

  assert.equal(lines[0], SALES_CSV_COLUMNS.join(','))
  assert.equal(
    lines[1],
    '2026-12-12 17:00,Feelin Fresh Round Tote Bag,,2,250,500,Yes,"Paid via GCash, picked up"'
  )
  assert.equal(lines[2], '')
  assert.equal(lines.length, 3)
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

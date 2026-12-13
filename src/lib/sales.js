// Sales summaries for the admin pages. The store is in the Philippines, so
// "this month" is counted in Manila time (UTC+8, no daylight saving),
// whatever the device's own time zone is.

export const STORE_TIME_ZONE = 'Asia/Manila'
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000

// The instant the current calendar month began in Manila.
export function getManilaMonthStart(now = new Date()) {
  const manilaClock = new Date(now.getTime() + MANILA_OFFSET_MS)

  return new Date(
    Date.UTC(manilaClock.getUTCFullYear(), manilaClock.getUTCMonth(), 1) -
      MANILA_OFFSET_MS
  )
}

export function getManilaMonthLabel(now = new Date()) {
  return now.toLocaleString('en-PH', {
    month: 'long',
    timeZone: STORE_TIME_ZONE,
  })
}

export function getSaleTotal(sale) {
  return Number(sale.quantity ?? 0) * Number(sale.unit_price ?? 0)
}

export function summarizeSales(sales) {
  return sales.reduce(
    (summary, sale) => ({
      count: summary.count + 1,
      units: summary.units + Number(sale.quantity ?? 0),
      total: summary.total + getSaleTotal(sale),
    }),
    { count: 0, units: 0, total: 0 }
  )
}

// Must match the sales_sold_via_check constraint in
// supabase/migrations/202612130001_sales_sold_via.sql.
export const SOLD_VIA_OPTIONS = [
  { value: 'marketplace', label: 'Marketplace' },
  { value: 'messenger', label: 'Messenger' },
  { value: 'in_person', label: 'In person' },
  { value: 'other', label: 'Other' },
]

export function getSoldViaLabel(value) {
  return (
    SOLD_VIA_OPTIONS.find((option) => option.value === value)?.label ?? ''
  )
}

function pad(value) {
  return String(value).padStart(2, '0')
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export const ALL_TIME = 'all'

// The Manila calendar month of a sale's date, as '2026-12', or null when
// the date cannot be read.
export function getManilaMonthKey(value) {
  const time = Date.parse(value)

  if (Number.isNaN(time)) {
    return null
  }

  const manila = new Date(time + MANILA_OFFSET_MS)

  return `${manila.getUTCFullYear()}-${pad(manila.getUTCMonth() + 1)}`
}

function parseMonthKey(key) {
  const [year, month] = key.split('-').map(Number)

  return { year, month }
}

// '2026-12' -> 'December 2026'.
export function getMonthLabel(key) {
  const { year, month } = parseMonthKey(key)

  return `${MONTH_NAMES[month - 1]} ${year}`
}

// '2026-12' -> '2026-11', '2027-01' -> '2026-12'.
export function getPreviousMonthKey(key) {
  const { year, month } = parseMonthKey(key)

  return month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`
}

// 'All time' or 'December 2026'.
export function getPeriodLabel(period) {
  return period === ALL_TIME ? 'All time' : getMonthLabel(period)
}

// The sales in a period: ALL_TIME, or a Manila month key such as '2026-12'.
export function getSalesInPeriod(sales, period) {
  if (period === ALL_TIME) {
    return sales
  }

  return sales.filter((sale) => getManilaMonthKey(sale.sold_at) === period)
}

// One row per Manila calendar month that has sales, newest first:
// { key: '2026-12', label: 'December 2026', count, units, total }.
// Sales with an unreadable date are left out.
export function summarizeSalesByMonth(sales) {
  const months = new Map()

  for (const sale of sales) {
    const key = getManilaMonthKey(sale.sold_at)

    if (!key) {
      continue
    }

    const row = months.get(key) ?? {
      key,
      label: getMonthLabel(key),
      count: 0,
      units: 0,
      total: 0,
    }

    row.count += 1
    row.units += Number(sale.quantity ?? 0)
    row.total += getSaleTotal(sale)
    months.set(key, row)
  }

  return [...months.values()].sort((a, b) => b.key.localeCompare(a.key))
}

// How a month's revenue compares with the month before it:
// "+₱500 vs November", "-₱120.50 vs November", "Same as November", or
// "No sales in November". The year is added when it differs
// ("vs December 2026" for January 2027).
export function describeMonthComparison(sales, monthKey) {
  const previousKey = getPreviousMonthKey(monthKey)
  const { year } = parseMonthKey(monthKey)
  const { year: previousYear, month: previousMonth } =
    parseMonthKey(previousKey)
  const previousName =
    previousYear === year
      ? MONTH_NAMES[previousMonth - 1]
      : getMonthLabel(previousKey)
  const previous = summarizeSales(getSalesInPeriod(sales, previousKey))

  if (previous.count === 0) {
    return { text: `No sales in ${previousName}`, direction: 'none' }
  }

  const current = summarizeSales(getSalesInPeriod(sales, monthKey))
  const difference = roundCents(current.total - previous.total)

  if (difference === 0) {
    return { text: `Same as ${previousName}`, direction: 'same' }
  }

  return {
    text: `${difference > 0 ? '+' : '-'}${formatPeso(Math.abs(difference))} vs ${previousName}`,
    direction: difference > 0 ? 'up' : 'down',
  }
}

// Number of sales per Sold via channel, in the order of SOLD_VIA_OPTIONS,
// then 'Not specified'. Channels with no sales are left out, unless every
// count is zero, when all are listed.
export function summarizeSoldVia(sales) {
  const entries = [
    ...SOLD_VIA_OPTIONS.map(({ value, label }) => ({ value, label, count: 0 })),
    { value: null, label: 'Not specified', count: 0 },
  ]
  const notSpecified = entries[entries.length - 1]

  for (const sale of sales) {
    const entry =
      entries.find((item) => item.value && item.value === sale.sold_via) ??
      notSpecified

    entry.count += 1
  }

  const withSales = entries.filter((entry) => entry.count > 0)

  return withSales.length > 0 ? withSales : entries
}

// "2026-12-13 14:05" in Manila time: sortable, and read the same by Excel
// and Google Sheets on any device.
export function formatManilaDateTime(value) {
  const time = Date.parse(value)

  if (Number.isNaN(time)) {
    return ''
  }

  const manila = new Date(time + MANILA_OFFSET_MS)

  return (
    `${manila.getUTCFullYear()}-${pad(manila.getUTCMonth() + 1)}-` +
    `${pad(manila.getUTCDate())} ${pad(manila.getUTCHours())}:` +
    `${pad(manila.getUTCMinutes())}`
  )
}

// All time: named by today's Manila date, lovelyn-it-sales-2026-12-14.csv.
// A month: named by the month, lovelyn-it-sales-2026-12.csv.
export function getSalesExportFileName(now = new Date(), period = ALL_TIME) {
  const suffix =
    period === ALL_TIME
      ? formatManilaDateTime(now.toISOString()).slice(0, 10)
      : period

  return `lovelyn-it-sales-${suffix}.csv`
}

// One CSV cell. Text that a spreadsheet would run as a formula (starting
// with = + - @, tab or carriage return) gets a leading apostrophe.
// Numbers are written as plain numbers.
export function toCsvCell(value) {
  if (value === null || value === undefined) {
    return ''
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : ''
  }

  let text = String(value)

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }

  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const SALES_CSV_COLUMNS = [
  'Date (Manila)',
  'Product',
  'Size',
  'Qty',
  'Unit price (PHP)',
  'Total (PHP)',
  'Sold via',
  'Used reserved stock',
  'Note',
]

function roundCents(value) {
  return Math.round(value * 100) / 100
}

export function getSalesCsvRow(sale) {
  return [
    formatManilaDateTime(sale.sold_at),
    sale.product_name ?? '',
    sale.variant_label ?? '',
    Number(sale.quantity ?? 0),
    roundCents(Number(sale.unit_price ?? 0)),
    roundCents(getSaleTotal(sale)),
    getSoldViaLabel(sale.sold_via),
    sale.used_reserved_stock ? 'Yes' : 'No',
    sale.note ?? '',
  ]
}

// The whole file: a UTF-8 byte order mark so Excel shows ₱ and accents
// correctly, a header row, and CRLF line endings.
export function buildSalesCsv(sales) {
  const lines = [SALES_CSV_COLUMNS, ...sales.map(getSalesCsvRow)].map(
    (row) => row.map(toCsvCell).join(',')
  )

  return `\uFEFF${lines.join('\r\n')}\r\n`
}

export function formatPeso(value, { cents = false } = {}) {
  return `₱${Number(value ?? 0).toLocaleString('en-PH', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
}

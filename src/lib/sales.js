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

export function formatPeso(value, { cents = false } = {}) {
  return `₱${Number(value ?? 0).toLocaleString('en-PH', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
}

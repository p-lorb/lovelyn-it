import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  ALL_TIME,
  STORE_TIME_ZONE,
  buildSalesCsv,
  describeMonthComparison,
  formatPeso,
  getPeriodLabel,
  getSaleTotal,
  getSalesExportFileName,
  getSalesInPeriod,
  getSoldViaLabel,
  summarizeSales,
  summarizeSalesByMonth,
  summarizeSoldVia,
} from '../lib/sales'

// Supabase returns at most 1,000 rows per request, so sales are read in
// batches. Totals and the CSV export then always cover every sale.
const SALES_BATCH_SIZE = 1000

async function fetchAllSales() {
  const allSales = []

  for (let from = 0; ; from += SALES_BATCH_SIZE) {
    const { data, error } = await supabase
      .from('sales')
      .select('*')
      .order('sold_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + SALES_BATCH_SIZE - 1)

    if (error) {
      throw error
    }

    allSales.push(...(data ?? []))

    if (!data || data.length < SALES_BATCH_SIZE) {
      return allSales
    }
  }
}

function downloadCsv(fileName, csv) {
  const url = URL.createObjectURL(
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  )
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function AdminSalesPage() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sales, setSales] = useState([])
  const [errorMessage, setErrorMessage] = useState('')
  const [exportMessage, setExportMessage] = useState('')
  const [selectedPeriod, setSelectedPeriod] = useState(ALL_TIME)

  useEffect(() => {
    async function loadSales() {
      const {
        data: { session: currentSession },
      } = await supabase.auth.getSession()

      setSession(currentSession)

      if (!currentSession) {
        setLoading(false)
        return
      }

      try {
        setSales(await fetchAllSales())
      } catch (error) {
        console.error('Sales history error:', error)
        setErrorMessage('Could not load sales history.')
      }

      setLoading(false)
    }

    loadSales()
  }, [])

  const monthRows = summarizeSalesByMonth(sales)
  // A month is only offered while it has sales; otherwise show all time.
  const period = monthRows.some((row) => row.key === selectedPeriod)
    ? selectedPeriod
    : ALL_TIME
  const periodLabel = getPeriodLabel(period)
  const periodSales = getSalesInPeriod(sales, period)
  const periodSummary = summarizeSales(periodSales)
  const comparison =
    period === ALL_TIME ? null : describeMonthComparison(sales, period)
  const soldViaSummary = summarizeSoldVia(periodSales)

  function selectPeriod(nextPeriod) {
    setSelectedPeriod(nextPeriod)
    setExportMessage('')
  }

  function handleExport() {
    const fileName = getSalesExportFileName(new Date(), period)

    downloadCsv(fileName, buildSalesCsv(periodSales))
    setExportMessage(
      `Downloaded ${fileName} with ${periodSales.length} ${
        periodSales.length === 1 ? 'sale' : 'sales'
      }.`
    )
  }

  if (loading) {
    return <main className="admin-sales-page">Loading sales...</main>
  }

  if (!session) {
    return (
      <main className="admin-sales-page">
        <h1>Admin sign-in required</h1>
        <Link to="/admin">Go to admin login</Link>
      </main>
    )
  }

  return (
    <main className="admin-sales-page">
      <header className="admin-edit-product-header admin-sales-header">
        <div>
          <Link to="/admin" className="admin-edit-back">
            ← Back to products
          </Link>
          <p className="admin-edit-eyebrow">Lovelyn It! Admin</p>
          <h1>Sales history</h1>
          <p className="admin-edit-product-name">
            A simple record of each completed sale.
          </p>
        </div>

        {!errorMessage && (
          <button
            type="button"
            className="admin-action-button admin-action-button-secondary"
            disabled={periodSales.length === 0}
            onClick={handleExport}
          >
            Export {period === ALL_TIME ? 'all time' : periodLabel}
          </button>
        )}
      </header>

      {errorMessage ? (
        <p className="admin-edit-error" role="alert">{errorMessage}</p>
      ) : (
        <>
          <div className="admin-sales-period">
            <label htmlFor="admin-sales-period-select">Period</label>
            <select
              id="admin-sales-period-select"
              value={period}
              onChange={(event) => selectPeriod(event.target.value)}
            >
              <option value={ALL_TIME}>All time</option>
              {monthRows.map((row) => (
                <option key={row.key} value={row.key}>{row.label}</option>
              ))}
            </select>
          </div>

          <section
            className="admin-stats admin-stats-three"
            aria-label={`Sales totals: ${periodLabel}`}
          >
            <div className="admin-stat">
              <span>Revenue</span>
              <strong>{formatPeso(periodSummary.total)}</strong>
              {comparison && (
                <small
                  className={`admin-sales-comparison admin-sales-comparison-${comparison.direction}`}
                >
                  {comparison.text}
                </small>
              )}
            </div>
            <div className="admin-stat">
              <span>Sales</span>
              <strong>{periodSummary.count}</strong>
            </div>
            <div className="admin-stat">
              <span>Units</span>
              <strong>{periodSummary.units}</strong>
            </div>
          </section>

          <p className="admin-sales-channels">
            <span className="admin-sales-channels-label">Sold via</span>{' '}
            {soldViaSummary
              .map((entry) => `${entry.label} ${entry.count}`)
              .join(' · ')}
          </p>

          {monthRows.length > 0 && (
            <section
              className="admin-sales-months"
              aria-labelledby="admin-sales-months-heading"
            >
              <h2 id="admin-sales-months-heading">By month</h2>
              <div className="admin-sales-table-wrap">
                <table className="admin-sales-table admin-sales-table-months">
                  <thead>
                    <tr>
                      <th scope="col">Month</th>
                      <th scope="col" className="admin-sales-num">Sales</th>
                      <th scope="col" className="admin-sales-num">Units</th>
                      <th scope="col" className="admin-sales-num">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthRows.map((row) => {
                      const selected = row.key === period

                      return (
                        // The whole row can be tapped; the month button
                        // inside it gives keyboard users the same action
                        // (its click bubbles up to the row).
                        <tr
                          key={row.key}
                          className={selected ? 'selected' : undefined}
                          onClick={() => selectPeriod(row.key)}
                        >
                          <th scope="row">
                            <button
                              type="button"
                              className="admin-sales-month-button"
                              aria-pressed={selected}
                            >
                              {row.label}
                            </button>
                          </th>
                          <td className="admin-sales-num">{row.count}</td>
                          <td className="admin-sales-num">{row.units}</td>
                          <td className="admin-sales-num admin-sales-total">
                            {formatPeso(row.total, { cents: true })}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {exportMessage && (
            <p className="admin-message" role="status">{exportMessage}</p>
          )}

          {sales.length === 0 ? (
            <div className="admin-empty-results">
              <strong>No sales recorded yet.</strong>
              <span>Use Record sale from a product when a purchase is completed.</span>
            </div>
          ) : (
            <section
              className="admin-sales-list"
              aria-labelledby="admin-sales-list-heading"
            >
              <h2 id="admin-sales-list-heading">Sales: {periodLabel}</h2>
              <div className="admin-sales-table-wrap">
                <table className="admin-sales-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Product</th>
                      <th scope="col">Size</th>
                      <th scope="col" className="admin-sales-num">Qty</th>
                      <th scope="col" className="admin-sales-num">Price/unit</th>
                      <th scope="col" className="admin-sales-num">Total</th>
                      <th scope="col">Sold via</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodSales.map((sale) => (
                      <tr key={sale.id}>
                        <td className="admin-sales-date">
                          {new Date(sale.sold_at).toLocaleString('en-PH', {
                            timeZone: STORE_TIME_ZONE,
                          })}
                        </td>
                        <td>{sale.product_name}</td>
                        <td>{sale.variant_label || '—'}</td>
                        <td className="admin-sales-num">{sale.quantity}</td>
                        <td className="admin-sales-num">
                          {formatPeso(sale.unit_price, { cents: true })}
                        </td>
                        <td className="admin-sales-num admin-sales-total">
                          {formatPeso(getSaleTotal(sale), { cents: true })}
                        </td>
                        <td className="admin-sales-channel">
                          {getSoldViaLabel(sale.sold_via) || '—'}
                        </td>
                        <td className="admin-sales-note">{sale.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  )
}

export default AdminSalesPage

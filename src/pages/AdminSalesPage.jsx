import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  STORE_TIME_ZONE,
  buildSalesCsv,
  formatPeso,
  getManilaMonthLabel,
  getSaleTotal,
  getSalesExportFileName,
  getSalesThisMonth,
  getSoldViaLabel,
  summarizeSales,
  summarizeSalesByMonth,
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

function describeSummary(summary) {
  return (
    `${summary.count} ${summary.count === 1 ? 'sale' : 'sales'} · ` +
    `${summary.units} ${summary.units === 1 ? 'unit' : 'units'}`
  )
}

function AdminSalesPage() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sales, setSales] = useState([])
  const [errorMessage, setErrorMessage] = useState('')
  const [exportMessage, setExportMessage] = useState('')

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

  function handleExport() {
    const fileName = getSalesExportFileName()

    downloadCsv(fileName, buildSalesCsv(sales))
    setExportMessage(
      `Downloaded ${fileName} with ${sales.length} ${
        sales.length === 1 ? 'sale' : 'sales'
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

  const monthSummary = summarizeSales(getSalesThisMonth(sales))
  const allTimeSummary = summarizeSales(sales)
  const monthRows = summarizeSalesByMonth(sales)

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
            disabled={sales.length === 0}
            onClick={handleExport}
          >
            Export CSV
          </button>
        )}
      </header>

      {errorMessage ? (
        <p className="admin-edit-error" role="alert">{errorMessage}</p>
      ) : (
        <>
          <section className="admin-stats admin-stats-two" aria-label="Sales totals">
            <div className="admin-stat">
              <span>This month ({getManilaMonthLabel()})</span>
              <strong>{formatPeso(monthSummary.total)}</strong>
              <small>{describeSummary(monthSummary)}</small>
            </div>
            <div className="admin-stat">
              <span>All time</span>
              <strong>{formatPeso(allTimeSummary.total)}</strong>
              <small>{describeSummary(allTimeSummary)}</small>
            </div>
          </section>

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
                    {monthRows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">{row.label}</th>
                        <td className="admin-sales-num">{row.count}</td>
                        <td className="admin-sales-num">{row.units}</td>
                        <td className="admin-sales-num admin-sales-total">
                          {formatPeso(row.total, { cents: true })}
                        </td>
                      </tr>
                    ))}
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
                  {sales.map((sale) => (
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
          )}
        </>
      )}
    </main>
  )
}

export default AdminSalesPage

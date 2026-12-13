import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  sortCategories,
  withCategoryNames,
} from '../lib/categories'
import {
  getAvailableQuantity,
  getEffectiveInventoryStatus,
  inventoryCanBePublished,
} from '../lib/inventory'
import {
  ADMIN_SORT_OPTIONS,
  getAttentionSummary,
  getReservationSummary,
  getStockValue,
  needsAttention,
  sortAdminProducts,
} from '../lib/adminInventory'
import {
  formatPeso,
  getManilaMonthLabel,
  getManilaMonthStart,
  summarizeSales,
} from '../lib/sales'
import AdminProductRow from '../components/AdminProductRow'
import CategoryManager from '../components/CategoryManager'
import RecordSaleDialog from '../components/RecordSaleDialog'
import ReservationDialog from '../components/ReservationDialog'

const PRODUCTS_PAGE_SIZE = 24

function isBlank(value) {
  return value === '' || value === null || value === undefined
}

function AdminPage() {
  const [session, setSession] = useState(null)
  const [checkingSession, setCheckingSession] = useState(true)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const [products, setProducts] = useState([])
  const [productsLoading, setProductsLoading] = useState(false)
  const [productsError, setProductsError] = useState(false)
  const [categories, setCategories] = useState([])
  const [saleProduct, setSaleProduct] = useState(null)
  const [reservationDialog, setReservationDialog] = useState(null)

  const [updatingProductId, setUpdatingProductId] = useState(null)
  const [stockDrafts, setStockDrafts] = useState({})
  const [priceDrafts, setPriceDrafts] = useState({})
  const [adminMessage, setAdminMessage] = useState('')

  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [visibilityFilter, setVisibilityFilter] = useState('all')
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [sortKey, setSortKey] = useState('newest')
  const [visibleCount, setVisibleCount] = useState(PRODUCTS_PAGE_SIZE)

  const [monthSales, setMonthSales] = useState(null)
  const [monthSalesError, setMonthSalesError] = useState(false)

  useEffect(() => {
    async function checkSession() {
      const { data } = await supabase.auth.getSession()

      setSession(data.session)
      setCheckingSession(false)
    }

    checkSession()

    const { data } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        setSession(newSession)
        setCheckingSession(false)

        if (!newSession) {
          setProducts([])
          setMonthSales(null)
          setCategories([])
          setStockDrafts({})
          setPriceDrafts({})
        }
      }
    )

    return () => {
      data.subscription.unsubscribe()
    }
  }, [])

  const loadProducts = useCallback(async () => {
    setProductsLoading(true)
    setProductsError(false)

    const { data, error } = await supabase
      .from('products')
      .select('*, categories(id, name, sort_order, is_active)')
      .order('id', { ascending: true })

    if (error) {
      console.error('Admin products error:', error)
      setProductsError(true)
      setProductsLoading(false)
      return
    }

    const loadedProducts = withCategoryNames(data)
    const initialStockDrafts = {}
    const initialPriceDrafts = {}

    loadedProducts.forEach((product) => {
      initialStockDrafts[product.id] = product.stock
      initialPriceDrafts[product.id] = product.price ?? ''
    })

    setProducts(loadedProducts)
    setStockDrafts(initialStockDrafts)
    setPriceDrafts(initialPriceDrafts)
    setProductsLoading(false)
  }, [])

  const loadCategories = useCallback(async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('id, name, sort_order, is_active')

    if (error) {
      console.error('Admin categories error:', error)
      return
    }

    setCategories(sortCategories(data))
  }, [])

  // Only the two columns the "this month" tile needs.
  const loadMonthSales = useCallback(async () => {
    setMonthSalesError(false)

    const { data, error } = await supabase
      .from('sales')
      .select('quantity, unit_price')
      .gte('sold_at', getManilaMonthStart().toISOString())

    if (error) {
      console.error('Monthly sales error:', error)
      setMonthSalesError(true)
      return
    }

    setMonthSales(summarizeSales(data ?? []))
  }, [])

  useEffect(() => {
    if (!session) {
      return undefined
    }

    const requestTimer = window.setTimeout(() => {
      loadProducts()
      loadCategories()
      loadMonthSales()
    }, 0)

    return () => {
      window.clearTimeout(requestTimer)
    }
  }, [loadCategories, loadMonthSales, loadProducts, session])

  async function handleLogin(event) {
    event.preventDefault()

    setLoginLoading(true)
    setErrorMessage('')

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      setErrorMessage(error.message)
    }

    setLoginLoading(false)
  }

  async function handleLogout() {
    await supabase.auth.signOut({
      scope: 'local',
    })
  }

  async function handlePublishedToggle(product) {
    const newPublishedValue = !product.published

    setAdminMessage('')

    if (newPublishedValue && !inventoryCanBePublished(product)) {
      setAdminMessage(
        `Cannot publish ${product.name}: add stock or variant stock first.`
      )
      return
    }

    setUpdatingProductId(product.id)

    const { error } = await supabase
      .from('products')
      .update({
        published: newPublishedValue,
      })
      .eq('id', product.id)

    if (error) {
      console.error('Publish update error:', error)

      setAdminMessage(
        'Something went wrong. Please try again.'
      )

      setUpdatingProductId(null)
      return
    }

    setProducts((currentProducts) =>
      currentProducts.map((currentProduct) =>
        currentProduct.id === product.id
          ? {
              ...currentProduct,
              published: newPublishedValue,
            }
          : currentProduct
      )
    )

    setAdminMessage(
      newPublishedValue
        ? `${product.name} is now published.`
        : `${product.name} is now unpublished.`
    )

    setUpdatingProductId(null)
  }

  async function handleStatusChange(product, newStatus) {
    setAdminMessage('')

    setUpdatingProductId(product.id)

    const { error } = await supabase
      .from('products')
      .update({
        status: newStatus,
      })
      .eq('id', product.id)

    if (error) {
      console.error('Status update error:', error)

      setAdminMessage(
        'Something went wrong. Please try again.'
      )

      setUpdatingProductId(null)
      return
    }

    setProducts((currentProducts) =>
      currentProducts.map((currentProduct) =>
        currentProduct.id === product.id
          ? {
              ...currentProduct,
              status: newStatus,
            }
          : currentProduct
      )
    )

    if (newStatus === 'reserved') {
      setAdminMessage(
        `${product.name} is now Reserved. Its stock is unchanged.`
      )
    } else {
      setAdminMessage(
        `${product.name} is now Available.`
      )
    }

    setUpdatingProductId(null)
  }

  function handleStockDraftChange(productId, value) {
    setStockDrafts((currentDrafts) => ({
      ...currentDrafts,
      [productId]: value,
    }))
  }

  function handleStockStep(product, step) {
    const currentValue = Number(
      stockDrafts[product.id] ?? product.stock ?? 0
    )
    const nextValue = currentValue + step

    if (nextValue < Number(product.reserved_quantity ?? 0)) {
      return
    }

    handleStockDraftChange(product.id, nextValue)
  }

  function handlePriceDraftChange(productId, value) {
    setPriceDrafts((currentDrafts) => ({
      ...currentDrafts,
      [productId]: value,
    }))
  }

  function hasStockChanged(product) {
    if (product.has_variants) {
      return false
    }

    const draft = stockDrafts[product.id]

    if (isBlank(draft)) {
      return true
    }

    return Number(draft) !== Number(product.stock)
  }

  function hasPriceChanged(product) {
    const draft = priceDrafts[product.id]

    if (isBlank(draft)) {
      return product.price !== null
    }

    return Number(draft) !== Number(product.price)
  }

  // Saves price and stock together in one update, only the fields that
  // changed. Same rules as before: stock cannot go below the reserved
  // quantity, and restocking a Sold product makes it Available again.
  async function handleSave(product) {
    const priceChanged = hasPriceChanged(product)
    const stockChanged = hasStockChanged(product)
    const updates = {}

    setAdminMessage('')

    if (!priceChanged && !stockChanged) {
      return
    }

    if (priceChanged) {
      const rawPrice = priceDrafts[product.id]
      let newPrice = null

      if (!isBlank(rawPrice)) {
        const parsedPrice = Number(rawPrice)

        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
          setAdminMessage(
            'Price must be 0 or higher, or leave it blank for "Price coming soon".'
          )
          return
        }

        newPrice = parsedPrice
      }

      updates.price = newPrice
    }

    if (stockChanged) {
      const rawStock = stockDrafts[product.id]

      if (isBlank(rawStock)) {
        setAdminMessage('Please enter a stock amount before saving.')
        return
      }

      const parsedStock = Number(rawStock)

      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        setAdminMessage('Stock must be a whole number of 0 or higher.')
        return
      }

      if (parsedStock < Number(product.reserved_quantity ?? 0)) {
        setAdminMessage(
          `Stock cannot be lower than ${product.reserved_quantity ?? 0} reserved unit(s). Release the reservation first.`
        )
        return
      }

      updates.stock = parsedStock

      if (parsedStock > 0 && product.status === 'sold') {
        updates.status = 'available'
      }
    }

    setUpdatingProductId(product.id)

    const { error } = await supabase
      .from('products')
      .update(updates)
      .eq('id', product.id)

    if (error) {
      console.error('Product update error:', error)
      setAdminMessage('Something went wrong. Please try again.')
      setUpdatingProductId(null)
      return
    }

    const updatedProduct = { ...product, ...updates }

    setProducts((currentProducts) =>
      currentProducts.map((currentProduct) =>
        currentProduct.id === product.id ? updatedProduct : currentProduct
      )
    )

    if ('price' in updates) {
      setPriceDrafts((currentDrafts) => ({
        ...currentDrafts,
        [product.id]: updates.price ?? '',
      }))
    }

    if ('stock' in updates) {
      setStockDrafts((currentDrafts) => ({
        ...currentDrafts,
        [product.id]: updates.stock,
      }))
    }

    const changes = []

    if ('price' in updates) {
      changes.push(
        updates.price === null
          ? 'price cleared'
          : `price ${formatPeso(updates.price)}`
      )
    }

    if ('stock' in updates) {
      changes.push(`stock ${updates.stock}`)
    }

    let message = `${product.name} saved: ${changes.join(', ')}.`

    if (updates.status === 'available') {
      const available = getAvailableQuantity(updatedProduct)

      message += ` It now has ${available} available ${
        available === 1 ? 'unit' : 'units'
      }, so its status was changed back to Available.`
    }

    setAdminMessage(message)
    setUpdatingProductId(null)
  }

  // Changing a filter or the sort starts again from the first page.
  function withPageReset(setter) {
    return (value) => {
      setter(value)
      setVisibleCount(PRODUCTS_PAGE_SIZE)
    }
  }

  const changeSearchQuery = withPageReset(setSearchQuery)
  const changeCategoryFilter = withPageReset(setCategoryFilter)
  const changeStatusFilter = withPageReset(setStatusFilter)
  const changeVisibilityFilter = withPageReset(setVisibilityFilter)
  const changeSortKey = withPageReset(setSortKey)

  function handleClearFilters() {
    setSearchQuery('')
    setCategoryFilter('all')
    setStatusFilter('all')
    setVisibilityFilter('all')
    setAttentionOnly(false)
    setVisibleCount(PRODUCTS_PAGE_SIZE)
  }

  function handleAttentionTile() {
    setAttentionOnly((isOn) => !isOn)
    setVisibleCount(PRODUCTS_PAGE_SIZE)
  }

  const filteredProducts = products.filter((product) => {
    const query = searchQuery
      .trim()
      .toLowerCase()

    const matchesSearch =
      !query ||
      product.name
        ?.toLowerCase()
        .includes(query) ||
      product.brand
        ?.toLowerCase()
        .includes(query) ||
      product.category
        ?.toLowerCase()
        .includes(query)

    const matchesCategory =
      categoryFilter === 'all' ||
      product.category_id === categoryFilter

    const matchesStatus =
      statusFilter === 'all' ||
      getEffectiveInventoryStatus(product) === statusFilter

    const matchesVisibility =
      visibilityFilter === 'all' ||
      (
        visibilityFilter === 'published' &&
        product.published
      ) ||
      (
        visibilityFilter === 'unpublished' &&
        !product.published
      )

    const matchesAttention =
      !attentionOnly || needsAttention(product)

    return (
      matchesSearch &&
      matchesCategory &&
      matchesStatus &&
      matchesVisibility &&
      matchesAttention
    )
  })

  const sortedProducts = sortAdminProducts(filteredProducts, sortKey)
  const visibleProducts = sortedProducts.slice(0, visibleCount)
  const remainingCount = sortedProducts.length - visibleProducts.length

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    visibilityFilter !== 'all' ||
    attentionOnly

  if (checkingSession) {
    return (
      <main className="admin-login-page">
        <p>
          Checking session...
        </p>
      </main>
    )
  }

  if (!session) {
    return (
      <main className="admin-login-page">
        <div className="admin-login-card">
          <p className="admin-eyebrow">
            Lovelyn It!
          </p>

          <h1>
            Store Admin
          </h1>

          <p className="admin-login-text">
            Sign in to manage products,
            inventory, and listings.
          </p>

          <form
            onSubmit={handleLogin}
            className="admin-login-form"
          >
            <label>
              Email

              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) =>
                  setEmail(event.target.value)
                }
                required
              />
            </label>

            <label>
              Password

              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                required
              />
            </label>

            {errorMessage && (
              <p className="admin-error" role="alert">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={loginLoading}
            >
              {loginLoading
                ? 'Signing in...'
                : 'Sign in'}
            </button>
          </form>
        </div>
      </main>
    )
  }

  const stockValue = getStockValue(products)
  const reservations = getReservationSummary(products)
  const attention = getAttentionSummary(products)
  const attentionParts = [
    attention.noPhoto > 0 && `${attention.noPhoto} no photo`,
    attention.noPrice > 0 && `${attention.noPrice} no price`,
    attention.unpublished > 0 && `${attention.unpublished} unpublished`,
  ].filter(Boolean)
  const monthLabel = getManilaMonthLabel()

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div>
          <p className="admin-eyebrow">
            Lovelyn It!
          </p>

          <h1>
            Store Admin
          </h1>

          <p className="admin-account">
            {session.user.email}
          </p>
        </div>

        <div className="admin-header-actions">
          <Link
            to="/admin/sales"
            className="admin-action-button admin-action-button-secondary"
          >
            Sales
          </Link>

          <Link
            to="/admin/products/new"
            className="admin-action-button admin-action-button-primary"
          >
            + Add product
          </Link>

          <button
            type="button"
            className="admin-action-button admin-action-button-tertiary"
            onClick={handleLogout}
          >
            Sign out
          </button>
        </div>
      </header>

      <section className="admin-stats" aria-label="Store summary">
        <Link to="/admin/sales" className="admin-stat admin-stat-link">
          <span>Sales in {monthLabel}</span>

          <strong>
            {monthSalesError
              ? '—'
              : monthSales
                ? formatPeso(monthSales.total)
                : '…'}
          </strong>

          <small>
            {monthSalesError
              ? 'Could not load sales'
              : monthSales
                ? `${monthSales.count} ${monthSales.count === 1 ? 'sale' : 'sales'} · ${monthSales.units} ${monthSales.units === 1 ? 'unit' : 'units'}`
                : 'Loading…'}
            <span className="admin-stat-link-cta">View sales →</span>
          </small>
        </Link>

        <div className="admin-stat">
          <span>Stock value</span>

          <strong>
            {productsLoading ? '…' : formatPeso(stockValue.value)}
          </strong>

          <small>
            {productsLoading
              ? 'Loading…'
              : stockValue.unpricedCount > 0
                ? `At list price · ${stockValue.unpricedCount} without a price not counted`
                : 'At list price, published or not'}
          </small>
        </div>

        <div className="admin-stat">
          <span>Reserved</span>

          <strong>
            {productsLoading
              ? '…'
              : `${reservations.units} ${reservations.units === 1 ? 'unit' : 'units'}`}
          </strong>

          <small>
            {productsLoading
              ? 'Loading…'
              : `${reservations.productCount} ${reservations.productCount === 1 ? 'product' : 'products'}` +
                (reservations.listingCount > 0
                  ? ` · ${reservations.listingCount} whole ${reservations.listingCount === 1 ? 'listing' : 'listings'}`
                  : '')}
          </small>
        </div>

        <button
          type="button"
          className={`admin-stat admin-stat-button${attentionOnly ? ' active' : ''}`}
          aria-pressed={attentionOnly}
          disabled={productsLoading}
          onClick={handleAttentionTile}
        >
          <span>Needs attention</span>

          <strong>
            {productsLoading
              ? '…'
              : `${attention.count} ${attention.count === 1 ? 'product' : 'products'}`}
          </strong>

          <small>
            {productsLoading
              ? 'Loading…'
              : attention.count === 0
                ? 'All have a photo and a price, and are published'
                : attentionParts.join(' · ')}
          </small>

          {!productsLoading && attention.count > 0 && (
            <small className="admin-stat-hint">
              {attentionOnly ? 'Showing only these · tap to clear' : 'Tap to show them'}
            </small>
          )}
        </button>
      </section>

      {adminMessage && (
        <p className="admin-message" role="status">
          {adminMessage}
        </p>
      )}

      <section className="admin-filter-panel">
        <div className="admin-filter-heading">
          <div>
            <h2>
              Find a product
            </h2>

            <p>
              Search your inventory or narrow it
              down using the filters.
            </p>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              className="admin-clear-filters"
              onClick={handleClearFilters}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="admin-filter-grid">
          <label className="admin-filter-field admin-filter-search">
            Search

            <input
              type="search"
              placeholder="Search by product, brand, or category..."
              value={searchQuery}
              onChange={(event) =>
                changeSearchQuery(event.target.value)
              }
            />
          </label>

          <label className="admin-filter-field">
            Category

            <select
              value={categoryFilter}
              onChange={(event) =>
                changeCategoryFilter(event.target.value)
              }
            >
              <option value="all">
                All categories
              </option>

              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>

          <label className="admin-filter-field">
            Status

            <select
              value={statusFilter}
              onChange={(event) =>
                changeStatusFilter(event.target.value)
              }
            >
              <option value="all">
                All statuses
              </option>

              <option value="available">
                Available
              </option>

              <option value="reserved">
                Reserved
              </option>

              <option value="sold_out">
                Sold out
              </option>
            </select>
          </label>

          <label className="admin-filter-field">
            Visibility

            <select
              value={visibilityFilter}
              onChange={(event) =>
                changeVisibilityFilter(event.target.value)
              }
            >
              <option value="all">
                All products
              </option>

              <option value="published">
                Published
              </option>

              <option value="unpublished">
                Unpublished
              </option>
            </select>
          </label>

          <label className="admin-filter-field">
            Sort by

            <select
              value={sortKey}
              onChange={(event) =>
                changeSortKey(event.target.value)
              }
            >
              {ADMIN_SORT_OPTIONS.map((option) => (
                <option value={option.value} key={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="admin-products">
        <div className="admin-section-header">
          <h2>
            Products
          </h2>

          <span>
            {productsLoading
              ? 'Loading...'
              : hasActiveFilters
                ? `${filteredProducts.length} of ${products.length} products`
                : `${products.length} products`}
          </span>
        </div>

        {productsError && (
          <div className="admin-empty-results" role="alert">
            <strong>
              We couldn’t load the inventory just now.
            </strong>

            <span>
              Please check your connection and try again.
            </span>

            <button
              type="button"
              onClick={loadProducts}
            >
              Try again
            </button>
          </div>
        )}

        {!productsLoading &&
          !productsError &&
          filteredProducts.length === 0 && (
            <div className="admin-empty-results">
              <strong>
                No products found.
              </strong>

              <span>
                Try changing your search or filters.
              </span>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}

        {!productsLoading &&
          !productsError &&
          visibleProducts.length > 0 && (
            <div className="admin-product-list">
              {visibleProducts.map((product) => (
                <AdminProductRow
                  key={product.id}
                  product={product}
                  priceDraft={priceDrafts[product.id]}
                  stockDraft={stockDrafts[product.id]}
                  hasChanges={
                    hasPriceChanged(product) || hasStockChanged(product)
                  }
                  isUpdating={updatingProductId === product.id}
                  onPriceDraftChange={(value) =>
                    handlePriceDraftChange(product.id, value)
                  }
                  onStockDraftChange={(value) =>
                    handleStockDraftChange(product.id, value)
                  }
                  onStockStep={(step) => handleStockStep(product, step)}
                  onSave={() => handleSave(product)}
                  onRecordSale={() => setSaleProduct(product)}
                  onReserve={() =>
                    setReservationDialog({ product, mode: 'reserve' })
                  }
                  onRelease={() =>
                    setReservationDialog({ product, mode: 'release' })
                  }
                  onListingStatusChange={(newStatus) =>
                    handleStatusChange(product, newStatus)
                  }
                  onPublishedToggle={() => handlePublishedToggle(product)}
                />
              ))}
            </div>
          )}

        {!productsLoading && !productsError && remainingCount > 0 && (
          <div className="admin-load-more">
            <button
              type="button"
              onClick={() =>
                setVisibleCount((count) => count + PRODUCTS_PAGE_SIZE)
              }
            >
              Show {Math.min(PRODUCTS_PAGE_SIZE, remainingCount)} more
              {' '}
              <span>({remainingCount} left)</span>
            </button>
          </div>
        )}
      </section>

      <details className="admin-collapsible">
        <summary>
          Categories
          <span>
            {categories.length}{' '}
            {categories.length === 1 ? 'category' : 'categories'}
            {' · '}
            tap to manage
          </span>
        </summary>

        <CategoryManager
          categories={categories}
          onCategoriesChanged={(nextCategories) =>
            setCategories(sortCategories(nextCategories))
          }
        />
      </details>

      {saleProduct && (
        <RecordSaleDialog
          product={saleProduct}
          onClose={() => setSaleProduct(null)}
          onRecorded={() => {
            setSaleProduct(null)
            setAdminMessage('Sale recorded and stock updated.')
            loadProducts()
            loadMonthSales()
          }}
        />
      )}

      {reservationDialog && (
        <ReservationDialog
          product={reservationDialog.product}
          mode={reservationDialog.mode}
          onClose={() => setReservationDialog(null)}
          onCompleted={() => {
            setReservationDialog(null)
            setAdminMessage(
              reservationDialog.mode === 'reserve'
                ? 'Stock reserved and availability updated.'
                : 'Reservation released and availability updated.'
            )
            loadProducts()
          }}
        />
      )}
    </main>
  )
}

export default AdminPage

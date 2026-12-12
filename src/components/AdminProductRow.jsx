import { Link } from 'react-router-dom'
import {
  getAvailableQuantity,
  getEffectiveInventoryStatus,
  getReservedQuantity,
} from '../lib/inventory'
import { getProductImageUrl } from '../lib/productImages'
import { isLowStock } from '../lib/adminInventory'
import { formatPeso } from '../lib/sales'
import ActionMenu from './ActionMenu'

const STATUS_LABELS = {
  available: 'Available',
  reserved: 'Reserved',
  sold_out: 'Sold out',
}

// One product in the admin list. Price and stock are edited in place with
// a single Save; Record sale and Edit stay visible; reserve, release,
// listing status and publishing live in the "⋯" menu.
function AdminProductRow({
  product,
  priceDraft,
  stockDraft,
  hasChanges,
  isUpdating,
  onPriceDraftChange,
  onStockDraftChange,
  onStockStep,
  onSave,
  onRecordSale,
  onReserve,
  onRelease,
  onListingStatusChange,
  onPublishedToggle,
}) {
  const imageUrl = getProductImageUrl(product.image_path)
  const effectiveStatus = getEffectiveInventoryStatus(product)
  const reservedQuantity = getReservedQuantity(product)
  const availableQuantity = getAvailableQuantity(product)
  const lowStock = isLowStock(product)
  const stockLocked = product.has_variants || isUpdating
  const editUrl = `/admin/products/${product.id}/edit`
  const priceInputId = `admin-price-${product.id}`
  const stockInputId = `admin-stock-${product.id}`

  const menuItems = [
    {
      label: 'Reserve stock…',
      disabled: availableQuantity === 0,
      onSelect: onReserve,
    },
    {
      label: 'Release reservation…',
      disabled: reservedQuantity === 0,
      onSelect: onRelease,
    },
    product.status === 'reserved'
      ? {
          label: 'Mark listing Available',
          onSelect: () => onListingStatusChange('available'),
        }
      : {
          label: 'Mark whole listing Reserved',
          onSelect: () => onListingStatusChange('reserved'),
        },
    product.published
      ? { label: 'Unpublish', tone: 'danger', onSelect: onPublishedToggle }
      : { label: 'Publish', onSelect: onPublishedToggle },
  ]

  return (
    <div className="admin-product-row">
      <div className="admin-product-summary">
        <Link
          to={editUrl}
          className="admin-product-thumbnail-link"
          tabIndex={-1}
          aria-hidden="true"
        >
          <div className="admin-product-thumbnail">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt=""
                loading="lazy"
                decoding="async"
                width="120"
                height="120"
              />
            ) : (
              <span>NO PHOTO</span>
            )}
          </div>
        </Link>

        <div className="admin-product-main">
          <div className="admin-product-title">
            <strong>{product.name}</strong>

            <span className="admin-product-badges">
              <span className={`admin-status-pill ${effectiveStatus}`}>
                {STATUS_LABELS[effectiveStatus] ?? effectiveStatus}
              </span>

              {lowStock && (
                <span className="admin-status-pill low-stock">1 left</span>
              )}

              <span
                className={
                  product.published ? 'admin-published' : 'admin-unpublished'
                }
              >
                {product.published ? 'Published' : 'Unpublished'}
              </span>
            </span>
          </div>

          <span>
            {product.category}
            {' · '}
            {product.stock} in stock
            {reservedQuantity > 0 && ` · ${reservedQuantity} reserved`}
            {' · '}
            {availableQuantity} available
            {' · '}
            {product.price !== null ? formatPeso(product.price) : 'No price yet'}
          </span>

          {product.has_variants && (
            <span className="admin-inventory-warning">
              Stock is managed by variants
            </span>
          )}
        </div>
      </div>

      <div className="admin-product-controls">
        <div className="admin-row-edit">
          <div className="admin-price-control">
            <label htmlFor={priceInputId} className="admin-price-symbol">
              <span className="visually-hidden">Price for {product.name}, </span>₱
            </label>

            <input
              id={priceInputId}
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              placeholder="Price"
              value={priceDraft ?? ''}
              disabled={isUpdating}
              onChange={(event) => onPriceDraftChange(event.target.value)}
            />
          </div>

          <div className="admin-stock-control">
            <button
              type="button"
              className="admin-stock-step"
              aria-label={`One less in stock for ${product.name}`}
              disabled={
                stockLocked || Number(stockDraft ?? 0) <= reservedQuantity
              }
              onClick={() => onStockStep(-1)}
            >
              −
            </button>

            <input
              id={stockInputId}
              type="number"
              inputMode="numeric"
              aria-label={`Stock for ${product.name}`}
              min={reservedQuantity}
              step="1"
              value={stockDraft ?? ''}
              disabled={stockLocked}
              onChange={(event) => onStockDraftChange(event.target.value)}
            />

            <button
              type="button"
              className="admin-stock-step"
              aria-label={`One more in stock for ${product.name}`}
              disabled={stockLocked}
              onClick={() => onStockStep(1)}
            >
              +
            </button>
          </div>

          <button
            type="button"
            className="admin-row-save"
            disabled={isUpdating || !hasChanges}
            onClick={onSave}
          >
            {isUpdating ? 'Saving…' : 'Save'}
          </button>
        </div>

        <div className="admin-row-actions">
          <button
            type="button"
            className="admin-row-primary"
            disabled={isUpdating || effectiveStatus === 'sold_out'}
            onClick={onRecordSale}
          >
            Record sale
          </button>

          <Link to={editUrl} className="admin-edit-button">
            Edit
          </Link>

          <ActionMenu
            label={`More actions for ${product.name}`}
            items={menuItems}
            disabled={isUpdating}
          />
        </div>
      </div>
    </div>
  )
}

export default AdminProductRow

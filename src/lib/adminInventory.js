// Summaries, sorting and filters for the admin product list. Pure functions
// over the product rows the admin page already loads.

import {
  INVENTORY_STATUSES,
  getReservedQuantity,
  toStockNumber,
} from './inventory.js'

export const ADMIN_SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'price-asc', label: 'Price (low to high)' },
  { value: 'price-desc', label: 'Price (high to low)' },
  { value: 'stock-asc', label: 'Stock (low to high)' },
]

function toPrice(price) {
  if (price === null || price === undefined || price === '') {
    return null
  }

  const amount = Number(price)

  return Number.isFinite(amount) ? amount : null
}

// Listing gaps worth fixing: no cover photo, no price, or not published.
export function getAttentionIssues(product) {
  return {
    noPhoto: !String(product.image_path ?? '').trim(),
    noPrice: toPrice(product.price) === null,
    unpublished: !product.published,
  }
}

export function needsAttention(product) {
  const issues = getAttentionIssues(product)

  return issues.noPhoto || issues.noPrice || issues.unpublished
}

// Products needing attention, and how many have each gap. A product can
// have more than one gap, so the parts can add up to more than the count.
export function getAttentionSummary(products) {
  const summary = { count: 0, noPhoto: 0, noPrice: 0, unpublished: 0 }

  for (const product of products) {
    const issues = getAttentionIssues(product)

    if (issues.noPhoto) summary.noPhoto += 1
    if (issues.noPrice) summary.noPrice += 1
    if (issues.unpublished) summary.unpublished += 1
    if (issues.noPhoto || issues.noPrice || issues.unpublished) {
      summary.count += 1
    }
  }

  return summary
}

// Physical stock at list price, published or not. Reserved units still
// count: they are on hand until sold. Products without a price are left
// out and counted so the total is not mistaken for complete.
export function getStockValue(products) {
  let value = 0
  let unpricedCount = 0

  for (const product of products) {
    const stock = toStockNumber(product.stock) ?? 0

    if (stock === 0) {
      continue
    }

    const price = toPrice(product.price)

    if (price === null) {
      unpricedCount += 1
    } else {
      value += stock * price
    }
  }

  return { value, unpricedCount }
}

// The app has two kinds of hold: a reserved quantity, and the older
// whole-listing Reserved status. Both are counted, separately.
export function getReservationSummary(products) {
  let units = 0
  let productCount = 0
  let listingCount = 0

  for (const product of products) {
    const reservedUnits = getReservedQuantity(product)
    const isReservedListing =
      product.status === INVENTORY_STATUSES.RESERVED

    units += reservedUnits

    if (reservedUnits > 0 || isReservedListing) {
      productCount += 1
    }

    if (isReservedListing) {
      listingCount += 1
    }
  }

  return { units, productCount, listingCount }
}

function compareNames(a, b) {
  return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'en', {
    sensitivity: 'base',
  })
}

function compareNewest(a, b) {
  const timeA = Date.parse(a.created_at ?? '') || 0
  const timeB = Date.parse(b.created_at ?? '') || 0

  return timeB - timeA || Number(b.id ?? 0) - Number(a.id ?? 0)
}

function comparePrice(a, b, direction) {
  const priceA = toPrice(a.price)
  const priceB = toPrice(b.price)

  // Products without a price always go last.
  if (priceA === null || priceB === null) {
    return (priceA === null) - (priceB === null) || compareNames(a, b)
  }

  return (priceA - priceB) * direction || compareNames(a, b)
}

export function sortAdminProducts(products, sortKey) {
  const sorted = [...products]

  switch (sortKey) {
    case 'name':
      return sorted.sort(compareNames)
    case 'price-asc':
      return sorted.sort((a, b) => comparePrice(a, b, 1))
    case 'price-desc':
      return sorted.sort((a, b) => comparePrice(a, b, -1))
    case 'stock-asc':
      return sorted.sort(
        (a, b) =>
          (toStockNumber(a.stock) ?? 0) - (toStockNumber(b.stock) ?? 0) ||
          compareNames(a, b)
      )
    case 'newest':
    default:
      return sorted.sort(compareNewest)
  }
}

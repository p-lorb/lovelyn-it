import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getReservationSummary,
  getStockValue,
  isLowStock,
  sortAdminProducts,
} from './adminInventory.js'

test('isLowStock is true only with exactly one unit available to buy', () => {
  assert.equal(isLowStock({ status: 'available', stock: 1 }), true)
  assert.equal(
    isLowStock({ status: 'available', stock: 3, reserved_quantity: 2 }),
    true
  )
  assert.equal(isLowStock({ status: 'available', stock: 2 }), false)
  assert.equal(isLowStock({ status: 'available', stock: 0 }), false)
  // A whole-listing Reserved item is unavailable, not low.
  assert.equal(isLowStock({ status: 'reserved', stock: 1 }), false)
  // Everything reserved: nothing left to buy.
  assert.equal(
    isLowStock({ status: 'available', stock: 1, reserved_quantity: 1 }),
    false
  )
})

test('getStockValue multiplies stock by price and counts unpriced items', () => {
  const result = getStockValue([
    { stock: 3, price: 250, published: true },
    { stock: 2, price: '99.50', published: false },
    { stock: 4, price: null },
    { stock: 0, price: null },
    { stock: 0, price: 1000 },
  ])

  assert.equal(result.value, 3 * 250 + 2 * 99.5)
  // The zero-stock item without a price is not worth flagging.
  assert.equal(result.unpricedCount, 1)
})

test('getReservationSummary counts reserved units and both kinds of hold', () => {
  const result = getReservationSummary([
    { status: 'available', stock: 5, reserved_quantity: 2 },
    { status: 'reserved', stock: 1, reserved_quantity: 0 },
    { status: 'reserved', stock: 3, reserved_quantity: 1 },
    { status: 'available', stock: 4, reserved_quantity: 0 },
  ])

  assert.deepEqual(result, { units: 3, productCount: 3, listingCount: 2 })
})

const products = [
  { id: 1, name: 'banana bag', price: 300, stock: 5, created_at: '2026-08-01T00:00:00Z' },
  { id: 2, name: 'Apple pouch', price: null, stock: 1, created_at: '2026-09-01T00:00:00Z' },
  { id: 3, name: 'cherry tote', price: 120, stock: 0, created_at: '2026-09-01T00:00:00Z' },
]

const names = (list) => list.map((product) => product.id)

test('sortAdminProducts sorts by newest, with id as a tie-breaker', () => {
  assert.deepEqual(names(sortAdminProducts(products, 'newest')), [3, 2, 1])
})

test('sortAdminProducts sorts names case-insensitively', () => {
  assert.deepEqual(names(sortAdminProducts(products, 'name')), [2, 1, 3])
})

test('sortAdminProducts puts unpriced products last in both directions', () => {
  assert.deepEqual(names(sortAdminProducts(products, 'price-asc')), [3, 1, 2])
  assert.deepEqual(names(sortAdminProducts(products, 'price-desc')), [1, 3, 2])
})

test('sortAdminProducts sorts by stock and does not change the input', () => {
  assert.deepEqual(names(sortAdminProducts(products, 'stock-asc')), [3, 2, 1])
  assert.deepEqual(names(products), [1, 2, 3])
})

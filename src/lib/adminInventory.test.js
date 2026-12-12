import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getAttentionIssues,
  getAttentionSummary,
  getReservationSummary,
  getStockValue,
  needsAttention,
  sortAdminProducts,
} from './adminInventory.js'

const complete = {
  image_path: 'products/1/cover/a.jpg',
  price: 250,
  published: true,
}

test('needsAttention flags a missing photo, a missing price or unpublished', () => {
  assert.equal(needsAttention(complete), false)
  assert.equal(needsAttention({ ...complete, image_path: null }), true)
  assert.equal(needsAttention({ ...complete, image_path: '  ' }), true)
  assert.equal(needsAttention({ ...complete, price: null }), true)
  assert.equal(needsAttention({ ...complete, published: false }), true)
  // A price of 0 is a price, not a missing one.
  assert.equal(needsAttention({ ...complete, price: 0 }), false)
})

test('getAttentionIssues reports each gap separately', () => {
  assert.deepEqual(
    getAttentionIssues({ image_path: '', price: null, published: false }),
    { noPhoto: true, noPrice: true, unpublished: true }
  )
})

test('getAttentionSummary counts products once and each gap separately', () => {
  assert.deepEqual(
    getAttentionSummary([
      complete,
      { ...complete, image_path: null, published: false },
      { ...complete, price: null },
      { ...complete, published: false },
    ]),
    { count: 3, noPhoto: 1, noPrice: 1, unpublished: 2 }
  )
  assert.deepEqual(getAttentionSummary([]), {
    count: 0,
    noPhoto: 0,
    noPrice: 0,
    unpublished: 0,
  })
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

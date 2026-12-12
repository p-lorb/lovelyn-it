import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatPeso,
  getManilaMonthStart,
  getManilaMonthLabel,
  summarizeSales,
} from './sales.js'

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

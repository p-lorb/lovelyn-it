import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compressImage,
  getExtensionForType,
  getScaledSize,
} from './compressImage.js'

test('getScaledSize keeps images at or under 1200px wide', () => {
  assert.deepEqual(getScaledSize(800, 600), { width: 800, height: 600 })
  assert.deepEqual(getScaledSize(1200, 1600), { width: 1200, height: 1600 })
})

test('getScaledSize shrinks wide images and keeps the aspect ratio', () => {
  assert.deepEqual(getScaledSize(4032, 3024), { width: 1200, height: 900 })
  assert.deepEqual(getScaledSize(3024, 4032), { width: 1200, height: 1600 })
})

test('getExtensionForType maps upload types to file extensions', () => {
  assert.equal(getExtensionForType('image/jpeg'), 'jpg')
  assert.equal(getExtensionForType('image/png'), 'png')
  assert.equal(getExtensionForType('image/webp'), 'webp')
})

test('compressImage returns the original file when the browser APIs are missing', async () => {
  const file = { name: 'photo.jpg', type: 'image/jpeg', size: 10 }
  assert.equal(await compressImage(file), file)
})

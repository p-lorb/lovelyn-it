import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PAGE_TITLE,
  PREVIEW_DESCRIPTION_MAX_LENGTH,
  getProductPageTitle,
  buildProductPreview,
  buildProductQueryUrl,
  formatPreviewPrice,
  getPublicImageUrl,
  truncateText,
} from './productPreview.js'

const SUPABASE_URL = 'https://example.supabase.co'

test('getProductPageTitle names the product or falls back to the store title', () => {
  assert.equal(
    getProductPageTitle(' Maurice Crossbody Bag '),
    'Maurice Crossbody Bag | Lovelyn It!'
  )
  assert.equal(getProductPageTitle(''), DEFAULT_PAGE_TITLE)
  assert.equal(getProductPageTitle(undefined), DEFAULT_PAGE_TITLE)
})

test('DEFAULT_PAGE_TITLE matches the title in index.html', async () => {
  const { readFile } = await import('node:fs/promises')
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8')

  assert.match(html, new RegExp(`<title>${DEFAULT_PAGE_TITLE.replace(/[|!]/g, '\\$&')}</title>`))
})

test('formatPreviewPrice formats pesos and skips missing prices', () => {
  assert.equal(formatPreviewPrice(1250), '₱1,250')
  assert.equal(formatPreviewPrice('499'), '₱499')
  assert.equal(formatPreviewPrice(null), null)
  assert.equal(formatPreviewPrice(undefined), null)
  assert.equal(formatPreviewPrice('not a price'), null)
})

test('truncateText leaves short text alone and collapses whitespace', () => {
  assert.equal(truncateText('  A   small\nbag ', 50), 'A small bag')
})

test('truncateText cuts long text at a word and adds an ellipsis', () => {
  const result = truncateText(
    'A compact crossbody bag for hands-free everyday carrying.',
    30
  )

  assert.equal(result, 'A compact crossbody bag for…')
  assert.ok(result.length <= 30)
})

test('getPublicImageUrl builds a public storage URL with encoded segments', () => {
  assert.equal(
    getPublicImageUrl(`${SUPABASE_URL}/`, 'products/red bag#1.webp'),
    `${SUPABASE_URL}/storage/v1/object/public/product-images/products/red%20bag%231.webp`
  )
  assert.equal(getPublicImageUrl(SUPABASE_URL, null), null)
})

test('buildProductQueryUrl asks only for published products by slug', () => {
  const url = new URL(buildProductQueryUrl(SUPABASE_URL, 'red-bag&x=1'))

  assert.equal(url.pathname, '/rest/v1/products')
  assert.equal(url.searchParams.get('slug'), 'eq.red-bag&x=1')
  assert.equal(url.searchParams.get('published'), 'eq.true')
  assert.equal(url.searchParams.get('limit'), '1')
})

test('buildProductPreview puts the price before a shortened description', () => {
  const preview = buildProductPreview({
    product: {
      name: 'Maurice Crossbody Bag',
      price: 1250,
      description: 'x '.repeat(200),
      image_path: 'products/maurice.webp',
    },
    supabaseUrl: SUPABASE_URL,
    pageUrl: 'https://lovelyn-it.pages.dev/products/maurice',
  })

  assert.equal(preview.title, 'Maurice Crossbody Bag | Lovelyn It!')
  assert.equal(preview.ogTitle, 'Maurice Crossbody Bag')
  assert.ok(preview.description.startsWith('₱1,250 · x x'))
  assert.ok(preview.description.length <= PREVIEW_DESCRIPTION_MAX_LENGTH)
  assert.equal(
    preview.imageUrl,
    `${SUPABASE_URL}/storage/v1/object/public/product-images/products/maurice.webp`
  )
  assert.equal(preview.url, 'https://lovelyn-it.pages.dev/products/maurice')
})

test('buildProductPreview uses the fallback description and omits a missing price', () => {
  const preview = buildProductPreview({
    product: { name: 'Maurice Crossbody Bag', price: null, description: '' },
    supabaseUrl: SUPABASE_URL,
    pageUrl: 'https://lovelyn-it.pages.dev/products/maurice',
  })

  assert.ok(preview.description.startsWith('A compact crossbody bag'))
  assert.equal(preview.imageUrl, null)
})

test('buildProductPreview returns null for a product without a name', () => {
  assert.equal(
    buildProductPreview({ product: { name: ' ' }, supabaseUrl: SUPABASE_URL }),
    null
  )
})

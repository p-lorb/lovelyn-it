// Builds the link-preview (Open Graph) tags for a product page. Used by the
// Cloudflare Pages Function in functions/products/[slug].js, which puts
// these values into index.html before it reaches Facebook's crawler, since
// the crawler does not run the React app. Kept free of imports other than
// plain modules so it bundles for the Workers runtime and runs in node --test.

import { getProductDescription } from './productDescriptions.js'

export const STORE_NAME = 'Lovelyn It!'
// Must match the <title> in index.html.
export const DEFAULT_PAGE_TITLE = 'Lovelyn It! | Good finds you’ll love'
export const PRODUCT_IMAGE_BUCKET = 'product-images'
export const PREVIEW_DESCRIPTION_MAX_LENGTH = 150

// Only the columns the preview needs: nothing else leaves Supabase.
const PREVIEW_COLUMNS = 'name,slug,price,description,image_path'

// Used by both the Pages Function and the React product page, so the tab
// title is the same whether the page was opened directly or navigated to.
export function getProductPageTitle(productName) {
  const name = String(productName ?? '').trim()

  return name ? `${name} | ${STORE_NAME}` : DEFAULT_PAGE_TITLE
}

export function formatPreviewPrice(price) {
  if (price === null || price === undefined || price === '') {
    return null
  }

  const amount = Number(price)

  if (!Number.isFinite(amount)) {
    return null
  }

  return `₱${amount.toLocaleString('en-PH')}`
}

export function truncateText(text, maxLength) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()

  if (clean.length <= maxLength) {
    return clean
  }

  // Leave room for the ellipsis, then cut at the last whole word.
  const cut = clean.slice(0, maxLength - 1)
  const lastSpace = cut.lastIndexOf(' ')
  const wordCut = lastSpace > maxLength / 2 ? cut.slice(0, lastSpace) : cut

  return `${wordCut.replace(/[\s.,;:!?-]+$/, '')}…`
}

function trimTrailingSlash(url) {
  return String(url).replace(/\/+$/, '')
}

export function getPublicImageUrl(supabaseUrl, imagePath) {
  if (!supabaseUrl || !imagePath) {
    return null
  }

  const encodedPath = String(imagePath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')

  return (
    `${trimTrailingSlash(supabaseUrl)}/storage/v1/object/public/` +
    `${PRODUCT_IMAGE_BUCKET}/${encodedPath}`
  )
}

export function buildProductQueryUrl(supabaseUrl, slug) {
  const params = new URLSearchParams({
    select: PREVIEW_COLUMNS,
    slug: `eq.${slug}`,
    // Filtered here as well as by RLS, so drafts never leak into previews.
    published: 'eq.true',
    limit: '1',
  })

  return `${trimTrailingSlash(supabaseUrl)}/rest/v1/products?${params}`
}

export function buildProductPreview({ product, supabaseUrl, pageUrl }) {
  const name = String(product?.name ?? '').trim()

  if (!name) {
    return null
  }

  const price = formatPreviewPrice(product.price)
  const pricePrefix = price ? `${price} · ` : ''
  const description =
    pricePrefix +
    truncateText(
      getProductDescription(product),
      PREVIEW_DESCRIPTION_MAX_LENGTH - pricePrefix.length
    )

  return {
    title: getProductPageTitle(name),
    ogTitle: name,
    description,
    imageUrl: getPublicImageUrl(supabaseUrl, product.image_path),
    imageAlt: `${name}, as photographed for ${STORE_NAME}`,
    url: pageUrl,
  }
}

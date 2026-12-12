// Cloudflare Pages Function for /products/:slug.
//
// Facebook, Messenger and other link-preview crawlers do not run JavaScript,
// so they only ever see the generic tags in index.html. This function serves
// the same built index.html, with the title and Open Graph tags rewritten
// for the product. The React app still loads and renders as usual.
//
// If the product is missing, unpublished, or Supabase is slow or failing,
// the page is served unchanged with the generic store preview.
//
// Runtime variables (Cloudflare Pages → Settings → Variables and Secrets,
// and .dev.vars locally): VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY.

import {
  buildProductPreview,
  buildProductQueryUrl,
} from '../../src/lib/productPreview.js'

const SUPABASE_TIMEOUT_MS = 1500

async function fetchPublishedProduct(env, slug) {
  const supabaseUrl = env.VITE_SUPABASE_URL
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY

  if (!supabaseUrl || !publishableKey || !slug) {
    return null
  }

  const response = await fetch(buildProductQueryUrl(supabaseUrl, slug), {
    headers: {
      apikey: publishableKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
  })

  if (!response.ok) {
    console.error(`Product preview lookup failed: ${response.status}`)
    return null
  }

  const rows = await response.json()

  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null
}

function decodeSlug(rawSlug) {
  try {
    return decodeURIComponent(String(rawSlug ?? '')).trim()
  } catch {
    return ''
  }
}

function setContent(value) {
  return {
    element(element) {
      element.setAttribute('content', value)
    },
  }
}

function rewriteHead(response, preview) {
  const rewriter = new HTMLRewriter()
    .on('title', {
      element(element) {
        // Text content is escaped by default.
        element.setInnerContent(preview.title)
      },
    })
    .on('meta[name="description"]', setContent(preview.description))
    .on('meta[property="og:url"]', setContent(preview.url))
    .on('meta[property="og:title"]', setContent(preview.ogTitle))
    .on('meta[property="og:description"]', setContent(preview.description))
    .on('meta[name="twitter:title"]', setContent(preview.ogTitle))
    .on('meta[name="twitter:description"]', setContent(preview.description))

  // Without a cover photo the store's default banner and its tags stay.
  if (preview.imageUrl) {
    rewriter
      .on('meta[property="og:image"]', setContent(preview.imageUrl))
      .on('meta[name="twitter:image"]', setContent(preview.imageUrl))
      .on('meta[property="og:image:alt"]', setContent(preview.imageAlt))
      // These describe the 1200×630 default banner, not the product photo.
      .on('meta[property="og:image:width"]', { element: (el) => el.remove() })
      .on('meta[property="og:image:height"]', { element: (el) => el.remove() })
  }

  const headers = new Headers(response.headers)

  // The body changes, so the shell's validators and length no longer apply.
  headers.delete('ETag')
  headers.delete('Content-Length')
  headers.set('Cache-Control', 'public, max-age=0, must-revalidate')

  return rewriter.transform(
    new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  )
}

export async function onRequestGet(context) {
  const { request, env, params } = context
  const slug = decodeSlug(params.slug)

  // Fetch the built app shell and the product at the same time. A fresh
  // request for "/" (not /index.html, which Pages redirects) and without the
  // visitor's conditional headers, so it is always a full 200 body.
  const shellPromise = env.ASSETS.fetch(new URL('/', request.url))
  const productPromise = fetchPublishedProduct(env, slug).catch((error) => {
    console.error('Product preview lookup error:', error?.message ?? error)
    return null
  })

  const [shell, product] = await Promise.all([shellPromise, productPromise])

  if (!shell.ok) {
    return context.next()
  }

  const pageUrl = new URL(request.url)
  pageUrl.search = ''
  pageUrl.hash = ''

  const preview = product
    ? buildProductPreview({
        product,
        supabaseUrl: env.VITE_SUPABASE_URL,
        pageUrl: pageUrl.toString(),
      })
    : null

  return preview ? rewriteHead(shell, preview) : shell
}

#!/usr/bin/env node
/**
 * One-time compression of existing product photos in Supabase Storage.
 *
 *   node scripts/compress-storage-images.mjs            # dry run (default)
 *   node scripts/compress-storage-images.mjs --apply    # upload + update rows
 *
 * For every image referenced by products.image_path or
 * product_images.image_path in the "product-images" bucket:
 *   1. Download the original and save it to image-backups/<same path>.
 *   2. Auto-rotate (EXIF), resize to max 1200px wide, re-encode in the
 *      same format, strip metadata.
 *   3. --apply only: upload it next to the original with "-c" before the
 *      extension (products/7/cover/1712345.jpg -> .../1712345-c.jpg),
 *      with a 1-year cache-control, then point the matching database rows
 *      at the new path.
 *
 * Original files are never modified or deleted. Delete them yourself
 * once the site is confirmed working (the list is in the report file).
 *
 * Needs .env.service.local (gitignored) in the project root with:
 *   SUPABASE_URL=https://<project>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=<service role key>
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'

const BUCKET = 'product-images'
const MAX_WIDTH = 1200
const CACHE_CONTROL = '31536000'
const COMPRESSED_SUFFIX = '-c'

const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)
const ENV_FILE = path.join(PROJECT_ROOT, '.env.service.local')
const BACKUP_DIR = path.join(PROJECT_ROOT, 'image-backups')

const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const APPLY = process.argv.includes('--apply')

// ---------------------------------------------------------------------------
// Helpers

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  }

  return `${Math.round(bytes / 1024)} KB`
}

function getExtension(filePath) {
  return path.posix.extname(filePath).slice(1).toLowerCase()
}

function toCompressedPath(filePath) {
  const extension = path.posix.extname(filePath)
  return (
    filePath.slice(0, filePath.length - extension.length) +
    COMPRESSED_SUFFIX +
    extension
  )
}

function isAlreadyCompressed(filePath) {
  const extension = path.posix.extname(filePath)
  return filePath
    .slice(0, filePath.length - extension.length)
    .endsWith(COMPRESSED_SUFFIX)
}

function fail(message) {
  console.error(`\nError: ${message}`)
  process.exit(1)
}

async function loadEnv() {
  try {
    await fs.access(ENV_FILE)
  } catch {
    fail(
      `Missing ${path.basename(ENV_FILE)} in the project root.\n` +
        'Create it with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    )
  }

  process.loadEnvFile(ENV_FILE)

  const url = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !serviceRoleKey) {
    fail(
      `${path.basename(ENV_FILE)} must define SUPABASE_URL and ` +
        'SUPABASE_SERVICE_ROLE_KEY.'
    )
  }

  return { url, serviceRoleKey }
}

async function compress(buffer, extension) {
  const pipeline = sharp(buffer, { failOn: 'none' })
    .rotate() // bake in EXIF orientation before metadata is stripped
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })

  if (extension === 'png') {
    pipeline.png({ compressionLevel: 9, adaptiveFiltering: true })
  } else if (extension === 'webp') {
    pipeline.webp({ quality: 80 })
  } else {
    pipeline.jpeg({ quality: 80, mozjpeg: true })
  }

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true })
  return { buffer: data, width: info.width, height: info.height }
}

// ---------------------------------------------------------------------------
// Main

async function main() {
  const { url, serviceRoleKey } = await loadEnv()

  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  console.log(
    APPLY
      ? '=== APPLY MODE: compressed copies will be uploaded and rows updated ==='
      : '=== DRY RUN: nothing in Supabase will change (add --apply to run) ==='
  )
  console.log(`Backups of originals: ${BACKUP_DIR}\n`)

  // Collect every database row that references an image.
  const [productsResult, galleryResult] = await Promise.all([
    supabase
      .from('products')
      .select('id, name, image_path')
      .not('image_path', 'is', null),
    supabase
      .from('product_images')
      .select('id, product_id, image_path')
      .not('image_path', 'is', null),
  ])

  if (productsResult.error) {
    fail(`Could not read products: ${productsResult.error.message}`)
  }

  if (galleryResult.error) {
    fail(`Could not read product_images: ${galleryResult.error.message}`)
  }

  // image path -> list of rows that use it
  const references = new Map()

  function addReference(imagePath, reference) {
    if (!imagePath) {
      return
    }

    if (!references.has(imagePath)) {
      references.set(imagePath, [])
    }

    references.get(imagePath).push(reference)
  }

  for (const product of productsResult.data) {
    addReference(product.image_path, {
      table: 'products',
      id: product.id,
      label: `products #${product.id} (${product.name})`,
    })
  }

  for (const image of galleryResult.data) {
    addReference(image.image_path, {
      table: 'product_images',
      id: image.id,
      label: `product_images #${image.id} (product #${image.product_id})`,
    })
  }

  const paths = [...references.keys()].sort()

  console.log(
    `Found ${paths.length} distinct image paths referenced by ` +
      `${productsResult.data.length} products rows and ` +
      `${galleryResult.data.length} product_images rows.\n`
  )

  const totals = {
    before: 0,
    after: 0,
    willChange: 0,
    rowsToUpdate: 0,
    skipped: 0,
    failed: 0,
  }
  const report = []

  for (const [index, oldPath] of paths.entries()) {
    const rows = references.get(oldPath)
    const prefix = `[${index + 1}/${paths.length}] ${oldPath}`
    const extension = getExtension(oldPath)
    const entry = {
      oldPath,
      newPath: null,
      rows: rows.map(({ table, id }) => ({ table, id })),
      status: null,
    }
    report.push(entry)

    if (isAlreadyCompressed(oldPath)) {
      console.log(`${prefix}\n    skip: already a compressed copy\n`)
      entry.status = 'skipped: already compressed'
      totals.skipped += 1
      continue
    }

    if (!CONTENT_TYPES[extension]) {
      console.log(`${prefix}\n    skip: unsupported extension ".${extension}"\n`)
      entry.status = 'skipped: unsupported extension'
      totals.skipped += 1
      continue
    }

    try {
      // 1. Download original and back it up.
      const { data: blob, error: downloadError } = await supabase.storage
        .from(BUCKET)
        .download(oldPath)

      if (downloadError) {
        throw new Error(`download failed: ${downloadError.message}`)
      }

      const original = Buffer.from(await blob.arrayBuffer())
      const backupPath = path.join(BACKUP_DIR, ...oldPath.split('/'))
      await fs.mkdir(path.dirname(backupPath), { recursive: true })
      await fs.writeFile(backupPath, original)

      // 2. Compress.
      const originalMeta = await sharp(original).metadata()
      const compressed = await compress(original, extension)

      const sizeLine =
        `    ${formatBytes(original.length)} ` +
        `(${originalMeta.width}x${originalMeta.height}) -> ` +
        `${formatBytes(compressed.buffer.length)} ` +
        `(${compressed.width}x${compressed.height})`

      if (compressed.buffer.length >= original.length) {
        console.log(`${prefix}\n${sizeLine}\n    skip: not smaller\n`)
        entry.status = 'skipped: not smaller'
        totals.skipped += 1
        continue
      }

      const newPath = toCompressedPath(oldPath)
      entry.newPath = newPath
      entry.bytesBefore = original.length
      entry.bytesAfter = compressed.buffer.length

      totals.before += original.length
      totals.after += compressed.buffer.length
      totals.willChange += 1
      totals.rowsToUpdate += rows.length

      console.log(`${prefix}\n${sizeLine}`)
      console.log(`    new path: ${newPath}`)

      for (const row of rows) {
        console.log(`    row: ${row.label}`)
      }

      if (!APPLY) {
        entry.status = 'dry run'
        console.log('')
        continue
      }

      // 3. Upload the compressed copy to the new path.
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(newPath, compressed.buffer, {
          cacheControl: CACHE_CONTROL,
          contentType: CONTENT_TYPES[extension],
          // The -c path is only ever written by this script, so a re-run
          // after a partial failure may safely replace it.
          upsert: true,
        })

      if (uploadError) {
        throw new Error(`upload failed: ${uploadError.message}`)
      }

      // 4. Point the database rows at the new file. Matching on the old
      //    path (not just id) means a row the admin changed meanwhile is
      //    left alone.
      for (const table of ['products', 'product_images']) {
        const ids = rows
          .filter((row) => row.table === table)
          .map((row) => row.id)

        if (ids.length === 0) {
          continue
        }

        const { data: updated, error: updateError } = await supabase
          .from(table)
          .update({ image_path: newPath })
          .in('id', ids)
          .eq('image_path', oldPath)
          .select('id')

        if (updateError) {
          throw new Error(
            `uploaded ${newPath}, but updating ${table} failed: ` +
              `${updateError.message}`
          )
        }

        if (updated.length !== ids.length) {
          console.log(
            `    warning: expected ${ids.length} ${table} row(s), ` +
              `updated ${updated.length}`
          )
        }
      }

      entry.status = 'applied'
      console.log('    done\n')
    } catch (error) {
      console.log(`${prefix}\n    FAILED: ${error.message}\n`)
      entry.status = `failed: ${error.message}`
      totals.failed += 1
    }
  }

  // Summary.
  const saved = totals.before - totals.after
  console.log('=== Totals ===')
  console.log(`Images to compress:   ${totals.willChange}`)
  console.log(`Database rows:        ${totals.rowsToUpdate}`)
  console.log(`Skipped:              ${totals.skipped}`)
  console.log(`Failed:               ${totals.failed}`)
  console.log(
    `Size:                 ${formatBytes(totals.before)} -> ` +
      `${formatBytes(totals.after)} (saves ${formatBytes(saved)}` +
      (totals.before
        ? `, ${Math.round((saved / totals.before) * 100)}%)`
        : ')')
  )

  await fs.mkdir(BACKUP_DIR, { recursive: true })
  const reportFile = path.join(
    BACKUP_DIR,
    `report-${APPLY ? 'apply' : 'dry-run'}-` +
      `${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  )
  await fs.writeFile(reportFile, JSON.stringify(report, null, 2))
  console.log(`\nReport (old path -> new path, rows): ${reportFile}`)

  if (!APPLY) {
    console.log('\nDry run only. Re-run with --apply to make these changes.')
  } else {
    console.log(
      '\nOriginal files were NOT deleted. Remove the "oldPath" files listed ' +
        'in the report once the site is confirmed working.'
    )
  }

  if (totals.failed > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

#!/usr/bin/env node
/**
 * Delete the original product photos that compress-storage-images.mjs
 * replaced with "-c" copies. Run on or after 19 December 2026.
 *
 *   node scripts/delete-original-images.mjs            # dry run (default)
 *   node scripts/delete-original-images.mjs --apply    # really delete
 *   node scripts/delete-original-images.mjs --report image-backups/report-apply-....json
 *
 * Pairs come from the compression reports in image-backups/: every entry
 * with status "applied" gives an original path and its "-c" path. By
 * default all report-apply-*.json files are read and merged (the first
 * run had one upload failure that the second run finished). Use --report,
 * once or more, to read only the files named.
 *
 * An original is deleted only when ALL of these are true:
 *   - the pair is sane: the new path is the original with "-c" added
 *   - the original is still in Storage (otherwise: "already gone")
 *   - the "-c" file is in Storage and is not empty
 *   - no products or product_images row points at the original
 *   - at least one products or product_images row points at the "-c" file
 * Anything else is skipped and listed with the reason. Nothing is deleted
 * without --apply. The local copies in image-backups/products/ are left
 * alone, so a deleted original can still be uploaded again by hand.
 *
 * Every run writes a log to image-backups/delete-log-<mode>-<time>.json.
 *
 * Needs .env.service.local (gitignored) in the project root with:
 *   SUPABASE_URL=https://<project>.supabase.co
 *   SUPABASE_SECRET_KEY=<secret key>   (SUPABASE_SERVICE_ROLE_KEY also works)
 */

import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const BUCKET = 'product-images'
const COMPRESSED_SUFFIX = '-c'
const DELETE_BATCH = 50
const PAGE = 1000

const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)
const ENV_FILE = path.join(PROJECT_ROOT, '.env.service.local')
const BACKUP_DIR = path.join(PROJECT_ROOT, 'image-backups')

// ---------------------------------------------------------------------------
// Helpers (exported so the logic can be checked without a real project)

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  }

  return `${Math.round(bytes / 1024)} KB`
}

export function toCompressedPath(filePath) {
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

function isSafeStoragePath(filePath) {
  return (
    typeof filePath === 'string' &&
    filePath.length > 0 &&
    !filePath.startsWith('/') &&
    !filePath.split('/').some((part) => part === '' || part === '.' || part === '..')
  )
}

/**
 * Turn report entries into { oldPath, newPath } pairs.
 * Returns { pairs, problems } where problems are entries that cannot be
 * trusted (bad paths, or two reports disagreeing on the new path).
 */
export function buildPairs(reports) {
  const byOldPath = new Map()
  const problems = []

  for (const { file, entries } of reports) {
    for (const entry of entries) {
      if (entry?.status !== 'applied') {
        continue
      }

      const { oldPath, newPath } = entry

      if (!isSafeStoragePath(oldPath) || !isSafeStoragePath(newPath)) {
        problems.push({ oldPath, newPath, reason: `bad path in ${file}` })
        continue
      }

      if (isAlreadyCompressed(oldPath) || newPath !== toCompressedPath(oldPath)) {
        problems.push({
          oldPath,
          newPath,
          reason: `new path is not the original plus "-c" (${file})`,
        })
        continue
      }

      const existing = byOldPath.get(oldPath)

      if (existing && existing.newPath !== newPath) {
        existing.conflict = true
        continue
      }

      if (!existing) {
        byOldPath.set(oldPath, {
          oldPath,
          newPath,
          reportBytes: entry.bytesBefore ?? null,
        })
      }
    }
  }

  const pairs = []

  for (const pair of byOldPath.values()) {
    if (pair.conflict) {
      problems.push({
        oldPath: pair.oldPath,
        newPath: pair.newPath,
        reason: 'reports disagree on the new path',
      })
    } else {
      pairs.push(pair)
    }
  }

  pairs.sort((a, b) => a.oldPath.localeCompare(b.oldPath))
  return { pairs, problems }
}

/**
 * Decide, for each pair, whether its original may be deleted.
 *   storageFiles: Map<path, { size }> of the files in the bucket that matter
 *   referencedPaths: Map<path, string[]> of rows ("products #3") per image path
 */
export function checkPairs(pairs, storageFiles, referencedPaths) {
  const toDelete = []
  const skipped = []
  const alreadyGone = []

  for (const pair of pairs) {
    const original = storageFiles.get(pair.oldPath)
    const compressed = storageFiles.get(pair.newPath)
    const oldRefs = referencedPaths.get(pair.oldPath) ?? []
    const newRefs = referencedPaths.get(pair.newPath) ?? []

    if (!original) {
      alreadyGone.push({ ...pair, reason: 'original is no longer in Storage' })
    } else if (!compressed) {
      skipped.push({ ...pair, reason: 'the "-c" file is missing from Storage' })
    } else if (!(compressed.size > 0)) {
      skipped.push({ ...pair, reason: 'the "-c" file in Storage is empty' })
    } else if (oldRefs.length > 0) {
      skipped.push({
        ...pair,
        reason: `the original is still used by ${oldRefs.join(', ')}`,
      })
    } else if (newRefs.length === 0) {
      skipped.push({
        ...pair,
        reason:
          'no products or product_images row uses the "-c" file ' +
          '(photo replaced or product deleted?); check by hand',
      })
    } else {
      toDelete.push({ ...pair, bytes: original.size ?? pair.reportBytes ?? 0 })
    }
  }

  return { toDelete, skipped, alreadyGone }
}

// ---------------------------------------------------------------------------
// Supabase access

function fail(message) {
  console.error(`\nError: ${message}`)
  process.exit(1)
}

function looksLikeSecretKey(key) {
  if (key.startsWith('sb_secret_')) {
    return true
  }

  // Legacy JWT keys: the payload says which role the key has.
  const parts = key.split('.')

  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
      return payload.role === 'service_role'
    } catch {
      return false
    }
  }

  return false
}

async function loadEnv() {
  try {
    await fs.access(ENV_FILE)
  } catch {
    fail(
      `Missing ${path.basename(ENV_FILE)} in the project root.\n` +
        'Create it with SUPABASE_URL and SUPABASE_SECRET_KEY.'
    )
  }

  process.loadEnvFile(ENV_FILE)

  const url = process.env.SUPABASE_URL
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    fail(
      `${path.basename(ENV_FILE)} must define SUPABASE_URL and ` +
        'SUPABASE_SECRET_KEY.'
    )
  }

  // A publishable/anon key only sees published products, so a photo used by
  // an unpublished product would look unused. Refuse to run with one.
  if (!looksLikeSecretKey(key)) {
    fail(
      'The key in .env.service.local is not a secret (service role) key. ' +
        'Use the secret key from Supabase > Project Settings > API Keys.'
    )
  }

  return { url, key }
}

async function readReports(reportArgs) {
  let files = reportArgs

  if (files.length === 0) {
    let names = []

    try {
      names = await fs.readdir(BACKUP_DIR)
    } catch {
      fail(`Cannot read ${BACKUP_DIR}. The compression reports should be there.`)
    }

    files = names
      .filter((name) => /^report-apply-.*\.json$/.test(name))
      .sort()
      .map((name) => path.join(BACKUP_DIR, name))
  }

  if (files.length === 0) {
    fail(`No report-apply-*.json files found in ${BACKUP_DIR}.`)
  }

  const reports = []

  for (const file of files) {
    let entries

    try {
      entries = JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
      fail(`Cannot read report ${file}: ${error.message}`)
    }

    if (!Array.isArray(entries)) {
      fail(`Report ${file} is not a list of entries.`)
    }

    reports.push({ file: path.basename(file), entries })
  }

  return reports
}

async function fetchAllRows(supabase, table) {
  const rows = []

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select('id, image_path')
      .not('image_path', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1)

    if (error) {
      fail(`Could not read ${table}: ${error.message}`)
    }

    rows.push(...data)

    if (data.length < PAGE) {
      return rows
    }
  }
}

async function loadReferences(supabase) {
  const referencedPaths = new Map()

  for (const table of ['products', 'product_images']) {
    for (const row of await fetchAllRows(supabase, table)) {
      if (!referencedPaths.has(row.image_path)) {
        referencedPaths.set(row.image_path, [])
      }

      referencedPaths.get(row.image_path).push(`${table} #${row.id}`)
    }
  }

  return referencedPaths
}

async function loadStorageFiles(supabase, pairs) {
  const folders = new Set()

  for (const pair of pairs) {
    folders.add(path.posix.dirname(pair.oldPath))
    folders.add(path.posix.dirname(pair.newPath))
  }

  const files = new Map()

  for (const folder of [...folders].sort()) {
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .list(folder === '.' ? '' : folder, {
          limit: PAGE,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        })

      if (error) {
        fail(`Could not list Storage folder ${folder}: ${error.message}`)
      }

      for (const item of data) {
        // Sub-folders come back with no id and no metadata.
        if (item.id === null || !item.metadata) {
          continue
        }

        const fullPath = folder === '.' ? item.name : `${folder}/${item.name}`
        files.set(fullPath, { size: Number(item.metadata.size) || 0 })
      }

      if (data.length < PAGE) {
        break
      }
    }
  }

  return files
}

function readArgs(argv) {
  const reportArgs = []
  let apply = false

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') {
      apply = true
    } else if (argv[i] === '--report' && argv[i + 1]) {
      reportArgs.push(path.resolve(argv[i + 1]))
      i += 1
    } else {
      fail(`Unknown option ${argv[i]}`)
    }
  }

  return { apply, reportArgs }
}

// ---------------------------------------------------------------------------
// Main

async function main() {
  const { apply, reportArgs } = readArgs(process.argv.slice(2))
  const { url, key } = await loadEnv()
  const { createClient } = await import('@supabase/supabase-js')
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  console.log(
    apply
      ? '=== APPLY MODE: originals that pass every check will be DELETED ==='
      : '=== DRY RUN: nothing will be deleted (add --apply to delete) ==='
  )

  const reports = await readReports(reportArgs)
  const { pairs, problems } = buildPairs(reports)

  console.log(
    `Read ${reports.length} report(s): ${pairs.length} original/"-c" pairs` +
      (problems.length ? `, ${problems.length} unusable entries` : '') +
      '.\n'
  )

  const referencedPaths = await loadReferences(supabase)
  const storageFiles = await loadStorageFiles(supabase, pairs)
  const { toDelete, skipped, alreadyGone } = checkPairs(
    pairs,
    storageFiles,
    referencedPaths
  )
  const skippedAll = [...problems, ...skipped]
  const totalBytes = toDelete.reduce((sum, item) => sum + item.bytes, 0)

  console.log(`${apply ? 'Deleting' : 'Would delete'} ${toDelete.length} originals:`)
  for (const item of toDelete) {
    console.log(`  ${item.oldPath}  (${formatBytes(item.bytes)})`)
  }

  if (skippedAll.length) {
    console.log(`\nSKIPPED ${skippedAll.length} (left in Storage):`)
    for (const item of skippedAll) {
      console.log(`  ${item.oldPath}\n      ${item.reason}`)
    }
  }

  if (alreadyGone.length) {
    console.log(`\nAlready gone from Storage: ${alreadyGone.length}`)
    for (const item of alreadyGone) {
      console.log(`  ${item.oldPath}`)
    }
  }

  const results = []

  if (apply) {
    for (let i = 0; i < toDelete.length; i += DELETE_BATCH) {
      const batch = toDelete.slice(i, i + DELETE_BATCH)
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .remove(batch.map((item) => item.oldPath))

      // remove() returns the objects it deleted; anything missing from that
      // list was not confirmed deleted.
      const removed = new Set((data ?? []).map((object) => object.name))

      for (const item of batch) {
        let result = 'deleted'

        if (error) {
          result = `failed: ${error.message}`
        } else if (!removed.has(item.oldPath)) {
          result = 'failed: not confirmed by Storage'
        }

        results.push({ ...item, result })
      }
    }
  }

  const deleted = results.filter((item) => item.result === 'deleted')
  const failed = results.filter((item) => item.result !== 'deleted')

  console.log('\n=== Totals ===')
  console.log(`Pairs in reports:     ${pairs.length}`)
  const doneList = apply ? deleted : toDelete
  const doneBytes = apply
    ? deleted.reduce((sum, item) => sum + item.bytes, 0)
    : totalBytes
  console.log(
    `${(apply ? 'Deleted:' : 'Would delete:').padEnd(22)}` +
      `${doneList.length} (${formatBytes(doneBytes)})`
  )
  console.log(`Skipped:              ${skippedAll.length}`)
  console.log(`Already gone:         ${alreadyGone.length}`)
  if (apply) {
    console.log(`Failed to delete:     ${failed.length}`)
    for (const item of failed) {
      console.log(`  ${item.oldPath}: ${item.result}`)
    }
  }

  await fs.mkdir(BACKUP_DIR, { recursive: true })
  const logFile = path.join(
    BACKUP_DIR,
    `delete-log-${apply ? 'apply' : 'dry-run'}-` +
      `${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  )
  await fs.writeFile(
    logFile,
    JSON.stringify(
      {
        mode: apply ? 'apply' : 'dry-run',
        ranAt: new Date().toISOString(),
        reports: reports.map((report) => report.file),
        deleted: apply ? deleted : [],
        failed,
        wouldDelete: apply ? [] : toDelete,
        skipped: skippedAll,
        alreadyGone,
      },
      null,
      2
    )
  )
  console.log(`\nLog: ${logFile}`)

  if (!apply) {
    console.log('\nDry run only. Check the list above, then re-run with --apply.')
  }

  if (failed.length > 0) {
    process.exitCode = 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}

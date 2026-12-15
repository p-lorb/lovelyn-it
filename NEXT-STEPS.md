# Lovelyn It: next steps

## What it is

A React + Supabase storefront for a small, real catalog. Buyers browse and message through Messenger.
The admin side handles products, categories, variants, reservations and sales history.
Live at https://lovelyn-it.pages.dev/ (Cloudflare Pages).

**Run locally:** `npm install`, create `.env.local` (variable names are in README.md), then `npm run dev`.
Checks: `npm run lint`, `npm test`, `npm run build`.

**Deploy:** Cloudflare Pages builds `dist/` from `main`. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
must be set in the Pages project for Production and Preview, because the link-preview function reads them at runtime.
Database changes go in `supabase/migrations/`. Apply them by hand, on staging first.

## Done recently (Dec 2026)

- Sales page redesigned around one period picker, with a sales-by-month table, totals, CSV export and an optional "Sold via" channel
- Admin product list redesigned: summary tiles, sorting, row menu and a "Needs attention" tile. The Sales tile links to the sales page
- Per-product link previews for Facebook/Messenger through a Pages Function
- Product photos compressed into "-c" copies (`scripts/compress-storage-images.mjs`), with caching headers
- Script and guide for deleting the old original photos (`scripts/delete-original-images.mjs`, `docs/RUN-ON-DEC-19.md`)

## What's left

- [ ] **On or after 19 Dec 2026:** delete the old original photos from Supabase Storage. Follow `docs/RUN-ON-DEC-19.md`
- [ ] **Later (30+ sales or 4+ months of data):** sales page pagination and search, default to the last 6 months, group months by year
- [ ] **Later:** reservations with buyer details (who reserved, contact, note), shown only to the admin
- [ ] **Later:** a `sitemap.xml` listing published product pages, linked from `robots.txt`
- [ ] Optional: once the originals are gone, delete the local `image-backups/` folder after a few weeks with no problems

## Prompts for an AI coding assistant

**1. Sales page for more data** (when there are 30+ sales or 4+ months)

> In Lovelyn It (React + Supabase), improve `src/pages/AdminSalesPage.jsx` for more data. Default the period picker to the last 6 months instead of all time. Group the sales-by-month table by year, with a subtotal per year. Add a search box that filters the sales list by product name, variant or note. Page the visible sales list at 25 rows with Previous and Next buttons. Keep the CSV export on the selected period. Put the logic in `src/lib/sales.js` with tests in `src/lib/sales.test.js`. Run `npm run lint`, `npm test` and `npm run build`. Don't touch `.env*` files.

**2. Reservations with buyer details**

> In Lovelyn It, let a reservation record who it is for: buyer name, contact (Messenger link or phone) and a note. Write a new migration in `supabase/migrations/` for an admin-only table or columns, with RLS so only admins can read it. The public catalog must never see buyer details. Update `src/components/ReservationDialog.jsx` and the reserve/release RPCs, and show active reservations with buyer details on the product edit page. Don't apply the migration; tell me the steps to run it on staging first. Add tests for the inventory logic. Don't put real buyer data in tests or seed files.

**3. Sitemap**

> In Lovelyn It, add a sitemap for search engines. Add a Cloudflare Pages Function at `functions/sitemap.xml.js` that lists `/` and every published product as `/products/<slug>`. Read the products from Supabase REST with the publishable key and published products only, like `functions/products/[slug].js` does. Cache the result for an hour. Add `Sitemap: https://lovelyn-it.pages.dev/sitemap.xml` to `public/robots.txt`. Test it with `npm run preview:pages`.

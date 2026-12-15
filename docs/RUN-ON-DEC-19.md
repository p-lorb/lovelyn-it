# Delete the old product photos (on or after 19 December 2026)

On 11–12 December every product photo was compressed into a new "-c" file, and the site now uses those.
The big originals are still in Supabase Storage as a backup. This removes them.

The script only deletes an original when its "-c" file is in Storage **and** the database uses the
"-c" file, not the original. Anything else is skipped and listed. Local copies of every original stay
in `image-backups/products/` on this PC.

## Steps

Open a terminal in the project folder (`corner-store`).

1. **Make the key file.** Create a file named `.env.service.local` in the project folder with:

   ```text
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SECRET_KEY=<secret key>
   ```

   Get both from Supabase → Project Settings → API Keys (use the **secret** key, not the publishable one).
   This file is gitignored. Never paste the key anywhere else.

2. **Dry run.** Nothing is deleted:

   ```text
   node scripts/delete-original-images.mjs
   ```

3. **Check the list.**
   - "Would delete" should be about 229 photos.
   - Read anything under **SKIPPED**. Those stay in Storage. A skip saying no row uses the "-c" file
     usually means the photo was replaced or the product deleted since; look at it by hand later.
   - A copy of the list is saved in `image-backups/delete-log-dry-run-….json`.

4. **Delete for real:**

   ```text
   node scripts/delete-original-images.mjs --apply
   ```

   It prints how many were deleted and writes `image-backups/delete-log-apply-….json`.
   If any say "failed", it is safe to run the same command again.

5. **Check the site.** Open https://lovelyn-it.pages.dev/ in a private window. Scroll the catalog,
   open a few products and their galleries, and open the admin product list. Every photo should show.

   If a photo is missing, upload the original from `image-backups/products/<same path>` back to the
   `product-images` bucket at the same path.

6. **Delete the key file:** remove `.env.service.local` from the project folder.

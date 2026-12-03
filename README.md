# Brand Intel

Monthly Active Product List → one row per ingredient, brand pages, team logins and activity log.
Stack: Vite + plain JavaScript, Supabase (logins, database, file storage), GitHub, Vercel.

## Folders
- `src/` – app code (`engine.js` = the splitting and Product ID rules)
- `supabase/` – database scripts, one per phase, plus the `admin-users` Edge Function

## Run on your PC
1. `npm install` (first time, and again whenever `package.json` changes)
2. Copy `.env.example` to `.env.local` and paste your Supabase URL + anon key
3. `npm run dev` → open the address it shows (usually http://localhost:5173)

Never commit `.env.local` or the service_role key.

## Database setup (new Supabase project, once)
1. Supabase → SQL Editor → run, in order:
   - `supabase/01_foundation.sql` – users & roles, activity log, security rules
   - `supabase/02_editions.sql` – lists (editions), Product IDs, fixes, formulation settings
   - `supabase/03_brands.sql` – brand fields and values, molecule library
   - `supabase/04_spelling.sql` – molecule spelling check results and corrections
2. Supabase → Edge Functions → create function **admin-users** → paste `supabase/functions/admin-users/index.ts` → Deploy
   (in the function's settings turn **Verify JWT** off – the function checks the Admin itself)
3. Open the app: while no login exists it shows "Create the first Admin" – enter name, User ID, password (one time only).

## Product ID rule
A Product ID stays with an SKU while its brand, formulation, strength and composition stay the same.
A change of pack size, SAP code or a leading "New" in the brand name keeps the ID (recorded in its history and in
Monthly report › Pack / SAP changed). A composition change gives a new ID.

## Excel downloads
Data › Full table › Download .xlsx is formatted (ExcelJS) and leaves out internal columns
(pack note, SAP, HSN, blend group, source text, original SKU name, review status, pack size check,
GST / prices, pack config, ingredient standard name) – they stay visible in the app.

## Molecule spelling check
Molecules › Spelling check compares every molecule name with the Indian Pharmacopoeia / INN spelling.
It uses the US NLM RxNorm service (called from the browser) only to confirm a name and suggest spellings,
then writes them the Indian way (Paracetamol, Sulphate). Names it can't confirm (Indian-only molecules,
cosmetic ingredients) show as Not found and can go through the spelling fill-in file. Nothing is renamed
until an Admin accepts it; Molecules › Corrected and the Download keep a record of every correction.

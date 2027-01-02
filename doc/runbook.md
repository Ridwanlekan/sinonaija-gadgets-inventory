# Operations runbook

## Daily checks
- Sign in and confirm `/dashboard` loads recent receipts.
- Confirm `/inventory` shows expected stock counts and statuses.
- Confirm PDF download from `/receipts/history` uses `<buyer-name>-<receipt-number>.pdf`.

## Navigating large tables
- `/inventory`, `/receipts/history`, `/customers` and `/sales` use client-side pagination: choose 10, 20, 50 or 100 rows per page, jump with Prev/Next, first/last or page numbers, and see the current range and page count (`Page X of Y`).
- Filters reset you to page 1; **Export CSV** always downloads every row matching the current filters, not just the visible page.

## Importing legacy stock
1. Go to `/inventory/import` as an `admin` or `business_manager`.
2. Upload the `.xlsx` workbook, review the sheet selection and preview.
3. Duplicates are merged by serial/IMEI (`sold` wins); existing units are skipped by `import_key`.
4. Verify counts on `/inventory` and `/inventory/catalogue` after import.

## Managing customers
1. Add profiles on `/customers` or tick **Save this buyer to the customer directory** when creating a receipt.
2. Select a saved customer on `/receipts/new` to pre-fill the name and phone and link the receipt to their profile.
3. Open `/customers/[id]` to edit contact details and review purchase history (legacy receipts match by phone or exact name).
4. Receipts keep their original `customer_name` snapshot, so deleting or renaming a customer never alters past receipts.

## Recording expenses
1. Sign in as an `admin` or `business_manager` and open `/expenses`.
2. For unit-specific costs (screen, keyboard, motherboard, battery replacement, bundled charger or unit logistics), click **+ Add expense**, set **Capitalised to inventory unit**, enter the IMEI(s), Product ID, serial or item code, and confirm the split amounts sum to the expense total.
3. For general business costs (salary, rent, utilities, marketing, admin), set **Period overhead**; no unit identifiers are needed.
4. To import a batch, click **Paste from sheet** and paste Date, IME(s)/Product ID, Device Description and Amount columns (with or without S/N). Resolve any unmatched identifiers before importing; rows with `-` and no identifier import as period overhead unless the description names a device part or accessory, which is held for manual unit linking.
5. Filter by search, cost treatment, category and date range; use **Export CSV** for all matching rows. Shipping, customs and logistics already included in inventory landed costs should not be entered again.

## Reviewing sales & profit
1. Sign in as an `admin` or `business_manager` and open `/sales`.
2. Review revenue, landed cost of goods sold (including capitalised unit expenses), gross profit, period overhead, net profit and margins; export the view with **Export CSV**.
3. Period overhead is deducted once from net profit for the selected date range; unit-specific expenses are already included in the sold unit's cost of goods sold, so they are never deducted twice.
4. If a receipt shows an amber **Cost coverage** badge or a banner about uncosted lines, link the sold inventory units on `/receipts/new` so landed costs are included.

## Reviewing business reports
1. Sign in as an `admin` or `business_manager` and open `/reports`.
2. Choose **Daily**, **Weekly** or **Monthly**, pick a containing date, and use **Previous**/**Next**/**Current** to move between periods.
3. Compare revenue and net profit against the previous equivalent period, review the trend chart, paginated period breakdown and top line items.
4. Use **Export CSV** for the full selected period (period breakdown, total row and top line items); capitalised unit costs are included in COGS and period overhead is matched by expense date.

## Selling a unit
1. On `/receipts/new`, pick an available inventory unit.
2. The unit price pre-fills from `actual_selling_price_naira` (or the quoted `selling_price_naira`) — edit it to the negotiated price.
3. Save the receipt; the unit is marked `sold`, linked to the receipt and its `actual_selling_price_naira` is set to the receipt line price.

## Common issues
- **`permission denied for table ...`**: re-run `supabase/schema.sql` (or `supabase db push`) so the `authenticated` grants are present.
- **Edit does not persist**: confirm your profile role is `admin` or `business_manager` (`select email, role from auth.users join profiles on profiles.id = auth.users.id;`) and that the `inventory managers manage inventory items` policy exists.
- **Serial already exists**: serial numbers are unique case-insensitively; edit or remove the conflicting unit.
- **PDF font/logo missing**: confirm `public/fonts/NotoSans.ttf` and `public/images/sinonaija-logo.jpg` exist in the deployment.

## Backups
Supabase manages database backups on hosted plans. Before destructive SQL, export the affected tables or use a Supabase branch database first.

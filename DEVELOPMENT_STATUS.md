# Sino Naija Gadgets — Development Status

_Last updated: 2027-01-02_

Unified summary of completed work and the remaining roadmap, combining earlier planning notes with the current codebase.

## 1. Completed developments

### Infrastructure
- Supabase database schema (`supabase/schema.sql`): `profiles`, `receipts`, `receipt_items`, `products` tables.
- Supabase authentication (email/password) and role model (`admin`, `business_manager`, `sales`) with Row Level Security policies.
- Environment configuration (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
- Public GitHub repository (`Ridwanlekan/sinonaija-gadgets-inventory`) and CI workflows: typecheck/build CI, CodeQL, gitleaks secret scan, dependency review, Dependabot, and `SECURITY.md`.

### Application
- Landing page and branded login screen.
- Administrator/staff login and logout.
- Authenticated dashboard showing recent receipts and summary cards (latest 8 receipts; paid-value card currently sums only those 8).
- Receipt creation form with multiple product lines and customer details.
- Automatic sequential receipt numbering in the format `SNG-YYYY-00001`.
- Professional black-and-gold receipt design with company logo (`public/images/sinonaija-logo.jpg`) and embedded Noto Sans font (`public/fonts/`).
- Naira currency and amount-in-words formatting.
- PDF generation and download after saving (generated client-side).
- Receipt history with search, filters and date ranges, including stats and status badges.
- Historical receipt PDF downloads and expandable receipt details.
- Product catalogue & inventory management (`/inventory`, `/inventory/new`, `/inventory/[id]`, `/inventory/catalogue`, `/inventory/import`):
  - Product model catalogue with brand, model, category, default specs, cost and selling prices.
  - One-record-per-unit inventory with automatic `SNG-INV-00001` numbering, serial/IMEI tracking, specs, accessories, landed costs, stock statuses (`in_stock`, `reserved`, `sold`, `returned`, `damaged`), sold details and automatic total cost/profit calculation.
  - Single-unit and bulk stock entry, manual "mark sold", and inventory-manager access for admins/business managers (read access for sales staff).
  - Excel import for the legacy `gadget_inventory_admin.xlsx` workbook with sheet selection, header matching, duplicate merging by serial/IMEI, existing-record skipping, automatic batch and catalogue product creation.
  - Inventory selection in receipt creation pre-fills line items and marks linked units sold when the receipt is saved.
- Customer management (`/customers`, `/customers/[id]`):
  - Customer profiles with contact details, notes, search and paid lifetime value.
  - Receipts link to `customers.customer_id` while keeping `customer_name` as a historical snapshot; legacy receipts also match by phone or exact name for purchase history.
  - Customer picker and "save buyer to directory" option in receipt creation; role-based RLS (business users read/create, creators/managers edit, managers delete).
- Sales & profit management (`/sales`):
  - Revenue, landed cost of goods sold, gross profit, gross margin, paid sales and outstanding totals per receipt and in aggregate, with search/status/date filters and CSV export.
  - Flags receipts whose line quantities exceed linked inventory units so understated costs are visible; manager-only view (`admin`, `business_manager`). Net profit deducts Stage 4 period overhead only; capitalised unit costs already sit in landed cost of goods sold.
- Expense management (`/expenses`):
  - Manager-only expense records with date, `allocation_type` (`inventory_unit` or `period`), category, description, amount, vendor, payment method and notes.
  - Unit-specific repairs, component replacements, accessories and unit logistics capitalise into `inventory_items.direct_cost_naira` via `expense_allocations` and trigger-maintained landed cost; salary, rent and other overhead reduce net profit once by date period.
  - Sheet paste import with IMEI/Product ID/serial resolution and unmatched-ID warnings, search/category/date/treatment filters, pagination, CSV export, and RLS restricted to `admin`/`business_manager`.
- Business reports (`/reports`):
  - Manager-only daily, weekly and monthly revenue, landed cost, gross profit, period overhead, net profit and margin reports with period navigation and previous-period comparison.
  - Revenue/net profit trend chart, paginated period breakdown, top selling receipt line items and full-period CSV export.
- Paginated tables and filtered CSV exports:
  - Shared pagination controls (10/20/50/100 rows per page, page numbers, Prev/Next, first/last, `Page X of Y`, row range) on `/inventory`, `/receipts/history`, `/customers`, `/sales` and `/reports`.
  - Filters reset to page 1; CSV export downloads all rows matching the filters, not just the visible page.

### Operational
- Initial Supabase project setup and admin account creation process documented in `README.md`.
- Role assignment SQL for admin and business manager accounts.
- Ordered database migrations (`supabase/migrations/`) plus `supabase/config.toml`, with `supabase/schema.sql` kept as the full SQL Editor reference; documented in `doc/migrations.md`.
- ESLint, Vitest unit tests (including legacy workbook import tests), centralised session helpers (`lib/session.ts`), Docker/compose build and operational docs in `doc/`; CI runs workflow lint, ESLint, typecheck, tests and build.
- Replaced `xlsx` and upgraded `jspdf` to resolve known dependency advisories.

## 2. Pending developments

Remaining roadmap, in recommended order:

| Stage | Development | Key features |
| --- | --- | --- |
| 1 | Product catalogue & inventory | Completed — see section 1. |
| 2 | Customer management | Completed — see section 1. |
| 3 | Sales & profit management | Completed — gross profit and margin per transaction; net profit after expense allocation in Stage 4. |
| 4 | Expense management | Completed — unit-cost capitalisation and period overhead — see section 1. |
| 5 | Business reports | Completed — daily, weekly and monthly profitability reports — see section 1. |
| 6 | User management | Administrator and Business Manager access, permissions and account management (including an in-app staff invitation/admin screen). |
| 7 | Audit trail | Track who creates receipts, changes records and performs important operations. |
| 8 | Security testing | Test access restrictions, database security and separate admin/staff user accounts. |
| 9 | Deployment | Publish the application online using Vercel (Pro/Enterprise for commercial use) and configure its production environment, including Supabase redirect URLs and a custom domain if desired. |

### Additional gaps noted in the codebase
- Receipt edit/voiding workflow.
- WhatsApp/receipt sharing.
- Analytics.
- Review RLS policies with separate admin and staff accounts before live customer data.

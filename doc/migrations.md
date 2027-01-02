# Database migrations

`supabase/migrations/` is the ordered source of truth for database changes. `supabase/schema.sql` is the full, pasteable schema kept in sync for the Supabase SQL Editor.

## Applying changes

### Supabase CLI (recommended)
```bash
supabase link --project-ref <PROJECT_REF>
supabase db push
```

### Supabase SQL Editor
Paste the entire `supabase/schema.sql` and click **Run**. It is idempotent (uses `if not exists`, `create or replace`, and `drop policy if exists` before recreating policies), so re-running it preserves existing data.

Current migrations: `0001_initial_schema.sql` (baseline, catalogue & inventory), `0002_customer_management.sql` (customers table and `receipts.customer_id`), `0003_expense_management.sql` (`expenses`, `expense_allocations`, `inventory_items.direct_cost_naira`, deferred allocation validation and manager-only `record_expense`/`update_expense` RPCs).

## Adding a new change
1. Create the next numbered file, e.g. `supabase/migrations/0004_next_change.sql`.
2. Append the same SQL to `supabase/schema.sql` so SQL Editor users stay in sync.
3. Test locally with `supabase db reset` (or against a branch database) before pushing.
4. Run `npm run typecheck && npm test && npm run build`.

## RLS and grants
All app tables (`profiles`, `receipts`, `receipt_items`, `products`, `inventory_batches`, `inventory_items`, `customers`, `expenses`, `expense_allocations`) have row-level security enabled. `authenticated` has CRUD grants on regular tables; `expenses`/`expense_allocations` writes go through manager-checked `record_expense`/`update_expense` RPCs. RLS policies restrict reads and deletes to the appropriate roles. Never disable RLS or expose the service-role key in the client.

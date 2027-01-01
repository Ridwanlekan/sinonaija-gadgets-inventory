-- ============================================================
-- Stage 2: Customer management
-- ============================================================

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) > 0),
  phone text,
  email text,
  address text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customers_name_idx on public.customers (lower(full_name));
create index if not exists customers_phone_idx on public.customers (phone);

drop trigger if exists customers_touch on public.customers;
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

alter table public.receipts add column if not exists customer_id uuid
  references public.customers(id) on delete set null;
create index if not exists receipts_customer_idx on public.receipts (customer_id);

alter table public.customers enable row level security;

drop policy if exists "business users read customers" on public.customers;
create policy "business users read customers" on public.customers for select
  to authenticated using (public.is_business_user());

drop policy if exists "business users create customers" on public.customers;
create policy "business users create customers" on public.customers for insert
  to authenticated with check (public.is_business_user() and created_by = auth.uid());

drop policy if exists "customer owners and managers update customers" on public.customers;
create policy "customer owners and managers update customers" on public.customers for update
  to authenticated
  using (public.is_inventory_manager() or (public.is_business_user() and created_by = auth.uid()))
  with check (public.is_inventory_manager() or (public.is_business_user() and created_by = auth.uid()));

drop policy if exists "inventory managers delete customers" on public.customers;
create policy "inventory managers delete customers" on public.customers for delete
  to authenticated using (public.is_inventory_manager());

grant select, insert, update, delete on public.customers to authenticated;
grant all on public.customers to service_role;

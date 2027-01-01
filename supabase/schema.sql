-- Run this entire script in Supabase SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text not null default 'sales' check (role in ('admin','business_manager','sales')),
  created_at timestamptz not null default now()
);

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text unique,
  customer_name text not null,
  customer_phone text,
  payment_method text not null default 'Bank transfer',
  payment_status text not null default 'paid' check (payment_status in ('paid','partial','unpaid')),
  total_amount numeric(14,2) not null check (total_amount >= 0),
  notes text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  description text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  default_price numeric(14,2) check (default_price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.set_receipt_number()
returns trigger language plpgsql as $$
declare next_no bigint;
begin
  if new.receipt_no is null then
    perform pg_advisory_xact_lock(hashtext('sng_receipt_sequence'));
    select coalesce(max(substring(receipt_no from '[0-9]+$')::bigint),0)+1 into next_no
    from public.receipts where receipt_no like 'SNG-' || to_char(now(),'YYYY') || '-%';
    new.receipt_no := 'SNG-' || to_char(now(),'YYYY') || '-' || lpad(next_no::text,5,'0');
  end if;
  return new;
end; $$;
drop trigger if exists receipts_number_before_insert on public.receipts;
create trigger receipts_number_before_insert before insert on public.receipts for each row execute function public.set_receipt_number();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,role) values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''),'sales');
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
alter table public.products enable row level security;

create or replace function public.is_business_user()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role in ('admin','business_manager','sales'));
$$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin');
$$;

drop policy if exists "users read own profile" on public.profiles;
create policy "users read own profile" on public.profiles for select to authenticated using (id=auth.uid() or public.is_admin());
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "business users read receipts" on public.receipts;
create policy "business users read receipts" on public.receipts for select to authenticated using (public.is_business_user());
drop policy if exists "business users create receipts" on public.receipts;
create policy "business users create receipts" on public.receipts for insert to authenticated with check (public.is_business_user() and created_by=auth.uid());
drop policy if exists "admin update receipts" on public.receipts;
create policy "admin update receipts" on public.receipts for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "business users read receipt items" on public.receipt_items;
create policy "business users read receipt items" on public.receipt_items for select to authenticated using (public.is_business_user());
drop policy if exists "business users create receipt items" on public.receipt_items;
create policy "business users create receipt items" on public.receipt_items for insert to authenticated with check (public.is_business_user());
drop policy if exists "admin delete receipt items" on public.receipt_items;
create policy "admin delete receipt items" on public.receipt_items for delete to authenticated using (public.is_admin());

drop policy if exists "business users read products" on public.products;
create policy "business users read products" on public.products for select to authenticated using (public.is_business_user());
drop policy if exists "admin manage products" on public.products;
create policy "admin manage products" on public.products for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============================================================
-- Stage 1: Product catalogue & inventory
-- ============================================================

-- Extend the existing product catalogue (model-level definitions).
alter table public.products add column if not exists brand text;
alter table public.products add column if not exists model text;
alter table public.products add column if not exists category text not null default 'phone';
alter table public.products add column if not exists default_cost_hkd numeric(14,2) check (default_cost_hkd is null or default_cost_hkd >= 0);
alter table public.products add column if not exists default_accessories text;
alter table public.products add column if not exists updated_at timestamptz not null default now();

-- Purchase batches / shipments (optional grouping for imported or bulk stock).
create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  shipment_date date,
  fx_rate numeric(12,4),
  source text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- One row per physical unit (serialized or bulk-created unit records).
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  item_code text unique,
  import_key text,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  brand text,
  model_name text,
  category text not null default 'phone',
  shipment_date date,
  serial_number text,
  imei_1 text,
  imei_2 text,
  sim_type text,
  condition text,
  description text,
  color text,
  ram_gb integer check (ram_gb is null or ram_gb >= 0),
  storage_gb integer check (storage_gb is null or storage_gb >= 0),
  accessories text,
  status text not null default 'in_stock'
    check (status in ('in_stock','reserved','sold','returned','damaged')),
  cost_price_hkd numeric(14,2) check (cost_price_hkd is null or cost_price_hkd >= 0),
  market_rate_hkd numeric(14,2) check (market_rate_hkd is null or market_rate_hkd >= 0),
  fx_rate numeric(12,4) check (fx_rate is null or fx_rate >= 0),
  cost_price_naira numeric(14,2) generated always as (
    round(coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0), 2)
  ) stored,
  cargo_fee_hkd numeric(14,2) check (cargo_fee_hkd is null or cargo_fee_hkd >= 0),
  local_transport_naira numeric(14,2) check (local_transport_naira is null or local_transport_naira >= 0),
  total_transport_naira numeric(14,2) generated always as (
    round(coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0) + coalesce(local_transport_naira, 0), 2)
  ) stored,
  total_cost_naira numeric(14,2) generated always as (
    round(
      coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(local_transport_naira, 0),
      2
    )
  ) stored,
  selling_price_naira numeric(14,2) check (selling_price_naira is null or selling_price_naira >= 0),
  actual_selling_price_naira numeric(14,2) check (actual_selling_price_naira is null or actual_selling_price_naira >= 0),
  profit_naira numeric(14,2) generated always as (
    round(
      coalesce(actual_selling_price_naira, selling_price_naira, 0)
      - (
        coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0)
        + coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0)
        + coalesce(local_transport_naira, 0)
      ),
      2
    )
  ) stored,
  batch_id uuid references public.inventory_batches(id) on delete set null,
  receipt_id uuid references public.receipts(id) on delete set null,
  sold_date date,
  sold_by text,
  buyer_location text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_items_status_idx on public.inventory_items(status);
create index if not exists inventory_items_product_idx on public.inventory_items(product_id);
create index if not exists inventory_items_receipt_idx on public.inventory_items(receipt_id);
create index if not exists inventory_items_serial_idx on public.inventory_items(serial_number);
create unique index if not exists inventory_items_serial_unique
  on public.inventory_items (upper(serial_number))
  where serial_number is not null and serial_number <> '';
create unique index if not exists inventory_items_import_key_unique
  on public.inventory_items (import_key)
  where import_key is not null;

-- Automatic inventory tag numbering: SNG-INV-00001, SNG-INV-00002, ...
create or replace function public.set_inventory_item_code()
returns trigger language plpgsql as $$
declare next_no bigint;
begin
  if new.item_code is null then
    perform pg_advisory_xact_lock(hashtext('sng_inventory_sequence'));
    select coalesce(max(substring(item_code from '[0-9]+$')::bigint), 0) + 1 into next_no
    from public.inventory_items
    where item_code like 'SNG-INV-%';
    new.item_code := 'SNG-INV-' || lpad(next_no::text, 5, '0');
  end if;
  return new;
end; $$;
drop trigger if exists inventory_items_code_before_insert on public.inventory_items;
create trigger inventory_items_code_before_insert
  before insert on public.inventory_items
  for each row execute function public.set_inventory_item_code();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists inventory_items_touch on public.inventory_items;
create trigger inventory_items_touch before update on public.inventory_items
  for each row execute function public.touch_updated_at();
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

alter table public.inventory_batches enable row level security;
alter table public.inventory_items enable row level security;

create or replace function public.is_inventory_manager()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin','business_manager')
  );
$$;

-- Products: all business users can read; admin/business_manager manage.
drop policy if exists "business users read products" on public.products;
create policy "business users read products" on public.products for select to authenticated using (public.is_business_user());
drop policy if exists "admin manage products" on public.products;
drop policy if exists "inventory managers manage products" on public.products;
create policy "inventory managers manage products" on public.products for all to authenticated
  using (public.is_inventory_manager()) with check (public.is_inventory_manager());

drop policy if exists "business users read inventory batches" on public.inventory_batches;
create policy "business users read inventory batches" on public.inventory_batches for select to authenticated using (public.is_business_user());
drop policy if exists "inventory managers manage inventory batches" on public.inventory_batches;
create policy "inventory managers manage inventory batches" on public.inventory_batches for all to authenticated
  using (public.is_inventory_manager()) with check (public.is_inventory_manager());

drop policy if exists "business users read inventory items" on public.inventory_items;
create policy "business users read inventory items" on public.inventory_items for select to authenticated using (public.is_business_user());
drop policy if exists "inventory managers manage inventory items" on public.inventory_items;
create policy "inventory managers manage inventory items" on public.inventory_items for all to authenticated
  using (public.is_inventory_manager()) with check (public.is_inventory_manager());

-- Sales staff can mark units sold by attaching them to a receipt, without
-- granting general inventory edit rights.
create or replace function public.record_inventory_sale(p_receipt_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_business_user() then
    raise exception 'Not authorized';
  end if;

  if not exists (
    select 1 from public.receipts r
    where r.id = p_receipt_id
      and (r.created_by = auth.uid() or public.is_inventory_manager())
  ) then
    raise exception 'Receipt not found';
  end if;

  update public.inventory_items i
  set status = 'sold',
      receipt_id = p_receipt_id,
      sold_date = current_date,
      sold_by = coalesce(
        (select full_name from public.profiles where id = auth.uid()),
        (select email from auth.users where id = auth.uid())
      ),
      actual_selling_price_naira = coalesce(
        (x->>'unit_price')::numeric,
        i.actual_selling_price_naira,
        i.selling_price_naira
      ),
      updated_at = now()
  from jsonb_array_elements(p_items) x
  where i.id = (x->>'inventory_item_id')::uuid
    and i.status in ('in_stock','reserved')
    and i.receipt_id is null;
end; $$;
revoke all on function public.record_inventory_sale(uuid, jsonb) from public;
grant execute on function public.record_inventory_sale(uuid, jsonb) to authenticated;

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

-- Explicit privileges for the PostgREST roles.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on
  public.profiles, public.receipts, public.receipt_items, public.customers,
  public.products, public.inventory_batches, public.inventory_items
  to authenticated;
grant all on
  public.profiles, public.receipts, public.receipt_items, public.customers,
  public.products, public.inventory_batches, public.inventory_items
  to service_role;
grant execute on function public.record_inventory_sale(uuid, jsonb) to authenticated, service_role;

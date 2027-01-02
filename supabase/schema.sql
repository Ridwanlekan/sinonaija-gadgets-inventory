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
  direct_cost_naira numeric(14,2) not null default 0 check (direct_cost_naira >= 0),
  total_cost_naira numeric(14,2) generated always as (
    round(
      coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(local_transport_naira, 0)
      + coalesce(direct_cost_naira, 0),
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
        + coalesce(direct_cost_naira, 0)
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

-- ============================================================
-- Stage 4: Expense management
-- Unit-specific costs (repairs, replacements, bundled accessories,
-- unit logistics) are capitalised into inventory cost. Only period
-- overhead expenses reduce net profit on the sales report.
-- ============================================================

alter table public.inventory_items
  add column if not exists direct_cost_naira numeric(14,2) not null default 0
  check (direct_cost_naira >= 0);

alter table public.inventory_items drop column if exists total_cost_naira;
alter table public.inventory_items add column total_cost_naira numeric(14,2)
  generated always as (
    round(
      coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0)
      + coalesce(local_transport_naira, 0)
      + coalesce(direct_cost_naira, 0),
      2
    )
  ) stored;

alter table public.inventory_items drop column if exists profit_naira;
alter table public.inventory_items add column profit_naira numeric(14,2)
  generated always as (
    round(
      coalesce(actual_selling_price_naira, selling_price_naira, 0)
      - (
        coalesce(cost_price_hkd, 0) * coalesce(fx_rate, 0)
        + coalesce(cargo_fee_hkd, 0) * coalesce(fx_rate, 0)
        + coalesce(local_transport_naira, 0)
        + coalesce(direct_cost_naira, 0)
      ),
      2
    )
  ) stored;

do $$
declare
  v_has_allocation boolean;
  v_constraint record;
begin
  if to_regclass('public.expenses') is null then
    return;
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'expenses'
      and column_name = 'allocation_type'
  ) into v_has_allocation;

  if v_has_allocation then
    return;
  end if;

  for v_constraint in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.expenses'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* 'category|allocation_type'
  loop
    execute format('alter table public.expenses drop constraint %I', v_constraint.conname);
  end loop;

  alter table public.expenses add column allocation_type text;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'expenses'
      and column_name = 'receipt_id'
  ) then
    update public.expenses
    set allocation_type = case
      when receipt_id is not null then 'inventory_unit'
      else 'period'
    end;
  else
    update public.expenses set allocation_type = 'period';
  end if;
  alter table public.expenses alter column allocation_type set not null;

  update public.expenses
  set category = case category
    when 'shipping' then 'unit_logistics'
    when 'customs' then 'unit_logistics'
    when 'logistics' then 'unit_logistics'
    when 'operational' then 'admin'
    else 'other'
  end
  where category not in (
    'repair_replacement','accessory','unit_logistics',
    'salary','rent','utilities','marketing','admin','other'
  );
  alter table public.expenses alter column category set not null;

  alter table public.expenses alter column expense_date set default current_date;
  alter table public.expenses alter column created_at set default now();
  alter table public.expenses alter column updated_at set default now();
end $$;

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null default current_date,
  allocation_type text not null check (allocation_type in ('inventory_unit','period')),
  category text not null check (category in (
    'repair_replacement','accessory','unit_logistics',
    'salary','rent','utilities','marketing','admin','other'
  )),
  description text not null check (length(trim(description)) > 0),
  vendor text,
  amount_naira numeric(14,2) not null check (amount_naira > 0),
  payment_method text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.expenses'::regclass
      and conname = 'expenses_allocation_type_check'
  ) then
    alter table public.expenses add constraint expenses_allocation_type_check
      check (allocation_type in ('inventory_unit','period'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.expenses'::regclass
      and conname = 'expenses_category_check'
  ) then
    alter table public.expenses add constraint expenses_category_check
      check (category in (
        'repair_replacement','accessory','unit_logistics',
        'salary','rent','utilities','marketing','admin','other'
      ));
  end if;
end $$;

create index if not exists expenses_date_idx on public.expenses (expense_date);
create index if not exists expenses_allocation_idx on public.expenses (allocation_type);
create index if not exists expenses_category_idx on public.expenses (category);

create table if not exists public.expense_allocations (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete restrict,
  amount_naira numeric(14,2) not null check (amount_naira > 0),
  created_at timestamptz not null default now(),
  unique (expense_id, inventory_item_id)
);

create index if not exists expense_allocations_item_idx
  on public.expense_allocations (inventory_item_id);

drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses
  for each row execute function public.touch_updated_at();

create or replace function public.refresh_inventory_direct_cost(p_item_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if p_item_id is null then return; end if;

  update public.inventory_items i
  set direct_cost_naira = coalesce(
    (select sum(ea.amount_naira) from public.expense_allocations ea
     where ea.inventory_item_id = p_item_id),
    0
  )
  where i.id = p_item_id;
end; $$;

create or replace function public.sync_inventory_direct_cost()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.refresh_inventory_direct_cost(old.inventory_item_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.refresh_inventory_direct_cost(new.inventory_item_id);
  end if;
  return null;
end; $$;

drop trigger if exists expense_allocations_sync_direct_cost on public.expense_allocations;
create trigger expense_allocations_sync_direct_cost
  after insert or update or delete on public.expense_allocations
  for each row execute function public.sync_inventory_direct_cost();

do $$
declare
  v_has_receipt boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'expenses'
      and column_name = 'receipt_id'
  ) into v_has_receipt;

  if not v_has_receipt then
    return;
  end if;

  with ranked as (
    select e.id as expense_id,
           u.id as inventory_item_id,
           round(e.amount_naira / count(*) over (partition by e.id), 2) as share,
           row_number() over (partition by e.id order by u.item_code, u.id) as rn,
           count(*) over (partition by e.id) as cnt,
           e.amount_naira
    from public.expenses e
    join public.inventory_items u on u.receipt_id = e.receipt_id
    where e.allocation_type = 'inventory_unit'
      and not exists (
        select 1 from public.expense_allocations ea where ea.expense_id = e.id
      )
  )
  insert into public.expense_allocations (expense_id, inventory_item_id, amount_naira)
  select expense_id,
         inventory_item_id,
         case
           when rn = cnt then amount_naira - share * (cnt - 1)
           else share
         end
  from ranked
  where share > 0;

  update public.expenses e
  set allocation_type = 'period'
  where e.allocation_type = 'inventory_unit'
    and not exists (
      select 1 from public.expense_allocations ea where ea.expense_id = e.id
    );

  drop index if exists public.expenses_receipt_idx;
  alter table public.expenses drop column if exists receipt_id;
end $$;

create or replace function public.validate_expense_allocation()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_id uuid;
  v_type text;
  v_amount numeric(14,2);
  v_allocated numeric(14,2);
begin
  if tg_table_name = 'expenses' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.expense_id;
  else
    v_id := new.expense_id;
  end if;

  select allocation_type, amount_naira into v_type, v_amount
  from public.expenses where id = v_id;

  if not found then return null; end if;

  select coalesce(sum(amount_naira), 0) into v_allocated
  from public.expense_allocations where expense_id = v_id;

  if v_type = 'inventory_unit' and abs(v_allocated - v_amount) > 0.01 then
    raise exception 'Inventory-unit expenses must have allocations summing to the expense amount';
  end if;
  if v_type = 'period' and v_allocated > 0 then
    raise exception 'Period expenses cannot have inventory-unit allocations';
  end if;

  return null;
end; $$;

drop trigger if exists expenses_allocation_check on public.expenses;
create constraint trigger expenses_allocation_check
  after insert or update on public.expenses
  deferrable initially deferred
  for each row execute function public.validate_expense_allocation();

drop trigger if exists expense_allocations_check on public.expense_allocations;
create constraint trigger expense_allocations_check
  after insert or update or delete on public.expense_allocations
  deferrable initially deferred
  for each row execute function public.validate_expense_allocation();

create or replace function public.record_expense(
  p_expense jsonb,
  p_allocations jsonb default '[]'::jsonb
) returns uuid language plpgsql security definer set search_path=public as $$
declare
  v_id uuid;
  v_type text;
  v_amount numeric(14,2);
  v_item uuid;
  v_line_amount numeric(14,2);
  v_total numeric(14,2) := 0;
  x jsonb;
begin
  if not public.is_inventory_manager() then
    raise exception 'Not authorized';
  end if;

  v_type := p_expense->>'allocation_type';
  if v_type not in ('inventory_unit', 'period') then
    raise exception 'Invalid allocation type';
  end if;

  v_amount := (p_expense->>'amount_naira')::numeric;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Expense amount must be greater than zero';
  end if;

  insert into public.expenses (
    expense_date, allocation_type, category, description, vendor,
    amount_naira, payment_method, notes, created_by
  ) values (
    coalesce((p_expense->>'expense_date')::date, current_date),
    v_type,
    p_expense->>'category',
    p_expense->>'description',
    nullif(p_expense->>'vendor', ''),
    v_amount,
    nullif(p_expense->>'payment_method', ''),
    nullif(p_expense->>'notes', ''),
    auth.uid()
  ) returning id into v_id;

  if v_type = 'inventory_unit' then
    if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
      raise exception 'Inventory-unit expenses require unit allocations';
    end if;

    for x in select * from jsonb_array_elements(p_allocations) loop
      v_item := (x->>'inventory_item_id')::uuid;
      v_line_amount := (x->>'amount_naira')::numeric;

      if v_item is null or v_line_amount is null or v_line_amount <= 0 then
        raise exception 'Invalid unit allocation';
      end if;
      if not exists (select 1 from public.inventory_items where id = v_item) then
        raise exception 'Inventory item not found';
      end if;

      v_total := v_total + v_line_amount;
      insert into public.expense_allocations (expense_id, inventory_item_id, amount_naira)
      values (v_id, v_item, v_line_amount);
    end loop;

    if abs(v_total - v_amount) > 0.01 then
      raise exception 'Unit allocations must sum to the expense amount';
    end if;
  end if;

  return v_id;
end; $$;

create or replace function public.update_expense(
  p_id uuid,
  p_expense jsonb,
  p_allocations jsonb default '[]'::jsonb
) returns uuid language plpgsql security definer set search_path=public as $$
declare
  v_type text;
  v_amount numeric(14,2);
  v_item uuid;
  v_line_amount numeric(14,2);
  v_total numeric(14,2) := 0;
  x jsonb;
begin
  if not public.is_inventory_manager() then
    raise exception 'Not authorized';
  end if;

  if not exists (select 1 from public.expenses where id = p_id) then
    raise exception 'Expense not found';
  end if;

  v_type := p_expense->>'allocation_type';
  if v_type not in ('inventory_unit', 'period') then
    raise exception 'Invalid allocation type';
  end if;

  v_amount := (p_expense->>'amount_naira')::numeric;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Expense amount must be greater than zero';
  end if;

  update public.expenses
  set expense_date = coalesce((p_expense->>'expense_date')::date, current_date),
      allocation_type = v_type,
      category = p_expense->>'category',
      description = p_expense->>'description',
      vendor = nullif(p_expense->>'vendor', ''),
      amount_naira = v_amount,
      payment_method = nullif(p_expense->>'payment_method', ''),
      notes = nullif(p_expense->>'notes', '')
  where id = p_id;

  delete from public.expense_allocations where expense_id = p_id;

  if v_type = 'inventory_unit' then
    if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' or jsonb_array_length(p_allocations) = 0 then
      raise exception 'Inventory-unit expenses require unit allocations';
    end if;

    for x in select * from jsonb_array_elements(p_allocations) loop
      v_item := (x->>'inventory_item_id')::uuid;
      v_line_amount := (x->>'amount_naira')::numeric;

      if v_item is null or v_line_amount is null or v_line_amount <= 0 then
        raise exception 'Invalid unit allocation';
      end if;
      if not exists (select 1 from public.inventory_items where id = v_item) then
        raise exception 'Inventory item not found';
      end if;

      v_total := v_total + v_line_amount;
      insert into public.expense_allocations (expense_id, inventory_item_id, amount_naira)
      values (p_id, v_item, v_line_amount);
    end loop;

    if abs(v_total - v_amount) > 0.01 then
      raise exception 'Unit allocations must sum to the expense amount';
    end if;
  end if;

  return p_id;
end; $$;

revoke all on function public.record_expense(jsonb, jsonb) from public;
revoke all on function public.update_expense(uuid, jsonb, jsonb) from public;
grant execute on function public.record_expense(jsonb, jsonb) to authenticated, service_role;
grant execute on function public.update_expense(uuid, jsonb, jsonb) to authenticated, service_role;

alter table public.expenses enable row level security;
alter table public.expense_allocations enable row level security;

do $$
declare
  v_policy text;
begin
  for v_policy in
    select policyname from pg_policies
    where schemaname = 'public'
      and tablename = 'expenses'
      and policyname not in (
        'inventory managers read expenses',
        'inventory managers delete expenses'
      )
  loop
    execute format('drop policy %I on public.expenses', v_policy);
  end loop;
end $$;

drop policy if exists "inventory managers read expenses" on public.expenses;
create policy "inventory managers read expenses" on public.expenses for select
  to authenticated using (public.is_inventory_manager());

drop policy if exists "inventory managers delete expenses" on public.expenses;
create policy "inventory managers delete expenses" on public.expenses for delete
  to authenticated using (public.is_inventory_manager());

drop policy if exists "inventory managers read expense allocations" on public.expense_allocations;
create policy "inventory managers read expense allocations" on public.expense_allocations for select
  to authenticated using (public.is_inventory_manager());

revoke all on public.expenses, public.expense_allocations from public, authenticated;
grant select, delete on public.expenses to authenticated;
grant select on public.expense_allocations to authenticated;
grant all on public.expenses, public.expense_allocations to service_role;

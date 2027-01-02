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

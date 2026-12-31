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

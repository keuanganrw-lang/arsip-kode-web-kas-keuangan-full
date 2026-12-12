create extension if not exists "uuid-ossp";

create table if not exists profiles (
    id uuid references auth.users on delete cascade primary key,
    email text unique not null,
    role text default 'viewer' check (role in ('admin', 'viewer')),
    created_at timestamptz default now()
);

create table if not exists categories (
    id uuid default uuid_generate_v4() primary key,
    name text unique not null,
    created_at timestamptz default now()
);

create table if not exists transactions (
    id uuid default uuid_generate_v4() primary key,
    category_id uuid references categories(id) on delete restrict not null,
    amount numeric(12,2) not null check (amount > 0 and amount <= 1000000000000),
    type text check (type in ('income', 'expense')) not null,
    description text,
    transaction_date date default current_date not null check (transaction_date <= current_date and transaction_date >= '2000-01-01'),
    created_by uuid references profiles(id) on delete set null,
    created_at timestamptz default now()
);

create table if not exists audit_logs (
    id uuid default uuid_generate_v4() primary key,
    user_id uuid references profiles(id) on delete set null,
    action text not null,
    table_name text not null,
    record_id uuid,
    details jsonb,
    created_at timestamptz default now()
);

insert into categories (name) values
    ('Kas Parkiran'),
    ('Kas Air'),
    ('Kas RW'),
    ('Duit Sampah'),
    ('Operasional'),
    ('Konsumsi')
on conflict (name) do nothing;

alter table profiles enable row level security;
alter table categories enable row level security;
alter table transactions enable row level security;
alter table audit_logs enable row level security;

-- GRANT & REVOKE PERMISSIONS
revoke all on profiles from public, anon, authenticated;
grant select, insert, update, delete on profiles to authenticated;
grant insert, update, delete on profiles to service_role;

revoke all on categories from public, anon, authenticated;
grant select on categories to anon, authenticated;
grant insert, update, delete on categories to authenticated, service_role;

revoke all on transactions from public, anon, authenticated;
grant select on transactions to anon, authenticated;
grant insert, update, delete on transactions to authenticated, service_role;

revoke all on audit_logs from public, anon, authenticated;
grant select on audit_logs to authenticated;
grant insert, update, delete on audit_logs to service_role;

-- SECURITY DEFINER FUNCTIONS
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'viewer')
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

create or replace function public.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'Unauthorized to change role';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_role_escalation() from public, anon;
grant execute on function public.prevent_role_escalation() to authenticated, service_role;

-- TRIGGERS
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists tr_prevent_role_escalation on profiles;
create trigger tr_prevent_role_escalation
  before update on profiles
  for each row execute function public.prevent_role_escalation();

-- RLS POLICIES
drop policy if exists "Allow users to read own profile" on profiles;
create policy "Allow users to read own profile" on profiles for select using (auth.uid() = id);

drop policy if exists "Allow admin read all profiles" on profiles;
create policy "Allow admin read all profiles" on profiles for select using (public.is_admin());

drop policy if exists "Allow admin insert profiles" on profiles;
create policy "Allow admin insert profiles" on profiles for insert with check (public.is_admin());

drop policy if exists "Allow admin update profiles" on profiles;
create policy "Allow admin update profiles" on profiles for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Allow admin delete profiles" on profiles;
create policy "Allow admin delete profiles" on profiles for delete using (public.is_admin());

drop policy if exists "Allow public read categories" on categories;
create policy "Allow public read categories" on categories for select using (true);

drop policy if exists "Allow admin insert categories" on categories;
create policy "Allow admin insert categories" on categories for insert with check (public.is_admin());

drop policy if exists "Allow admin update categories" on categories;
create policy "Allow admin update categories" on categories for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Allow admin delete categories" on categories;
create policy "Allow admin delete categories" on categories for delete using (public.is_admin());

drop policy if exists "Allow public read transactions" on transactions;
create policy "Allow public read transactions" on transactions for select using (true);

drop policy if exists "Allow admin insert transactions" on transactions;
create policy "Allow admin insert transactions" on transactions for insert with check (public.is_admin());

drop policy if exists "Allow admin update transactions" on transactions;
create policy "Allow admin update transactions" on transactions for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Allow admin delete transactions" on transactions;
create policy "Allow admin delete transactions" on transactions for delete using (public.is_admin());

drop policy if exists "Allow admin select audit_logs" on audit_logs;
create policy "Allow admin select audit_logs" on audit_logs for select using (public.is_admin());

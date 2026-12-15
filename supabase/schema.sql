-- Low Grass: βάση για κατάλογο, παραγγελίες και κάρτα επιβράβευσης (5 καφέδες, ο 6ος δώρο)
-- Τρέχει μία φορά σε νέο Supabase project. Μετά τρέχει το seed_menu.sql.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  phone text not null,
  email text not null,
  consent_email boolean not null default false,
  consent_sms boolean not null default false,
  consent_at timestamptz not null default now(),
  stamps int not null default 0,
  free_redeemed int not null default 0,
  is_staff boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.menu_items (
  id text primary key,
  cat text not null,
  name text not null,
  descr text,
  price numeric(6,2) not null check (price >= 0),
  coffee boolean not null default false,
  groups jsonb not null default '[]',
  sort int not null default 0,
  active boolean not null default true
);

create table public.orders (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.profiles on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  lines jsonb not null,
  total numeric(8,2) not null,
  coffees int not null default 0,
  free_used boolean not null default false,
  mode text not null check (mode in ('take','sit')),
  pickup text not null,
  note text,
  status text not null default 'new' check (status in ('new','making','ready','done','cancel')),
  created_at timestamptz not null default now()
);
create index orders_customer_idx on public.orders (customer_id, created_at desc);
create index orders_status_idx on public.orders (status, created_at desc);

create table public.promos (
  id bigint generated always as identity primary key,
  title text not null,
  body text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Ποιος είναι προσωπικό
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_staff from public.profiles where id = auth.uid()), false)
$$;

alter table public.profiles enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.promos enable row level security;

-- Ο πελάτης βλέπει μόνο τα δικά του. Το προσωπικό βλέπει όλα. Αλλαγές γίνονται μόνο μέσα από τις συναρτήσεις παρακάτω.
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());

create policy menu_read on public.menu_items for select to anon, authenticated using (true);
create policy menu_staff_insert on public.menu_items for insert to authenticated with check (public.is_staff());
create policy menu_staff_update on public.menu_items for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy menu_staff_delete on public.menu_items for delete to authenticated using (public.is_staff());

create policy orders_read on public.orders for select to authenticated
  using (customer_id = auth.uid() or public.is_staff());

create policy promos_read on public.promos for select to anon, authenticated using (active or public.is_staff());
create policy promos_staff_insert on public.promos for insert to authenticated with check (public.is_staff());
create policy promos_staff_update on public.promos for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy promos_staff_delete on public.promos for delete to authenticated using (public.is_staff());

revoke insert, update, delete on public.profiles, public.orders from anon, authenticated;
revoke all on public.profiles, public.orders from anon;

-- Εγγραφή ή αλλαγή στοιχείων πελάτη
create or replace function public.save_profile(p_name text, p_phone text, p_email text, p_c_email boolean, p_c_sms boolean)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  if auth.uid() is null then raise exception 'NO_SESSION'; end if;
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, '')); p_email := lower(btrim(coalesce(p_email, '')));
  if length(p_name) < 1 or length(p_name) > 60 then raise exception 'BAD_NAME'; end if;
  if p_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'BAD_PHONE'; end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_email) > 120 then raise exception 'BAD_EMAIL'; end if;
  insert into public.profiles (id, name, phone, email, consent_email, consent_sms)
  values (auth.uid(), p_name, p_phone, p_email, coalesce(p_c_email, false), coalesce(p_c_sms, false))
  on conflict (id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email,
    consent_email = excluded.consent_email, consent_sms = excluded.consent_sms, consent_at = now()
  returning * into v;
  return v;
end $$;

-- Αλλαγή συγκατάθεσης από την κάρτα
create or replace function public.set_consent(p_c_email boolean, p_c_sms boolean)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare v public.profiles;
begin
  update public.profiles set consent_email = coalesce(p_c_email, false), consent_sms = coalesce(p_c_sms, false), consent_at = now()
  where id = auth.uid() returning * into v;
  if not found then raise exception 'NO_PROFILE'; end if;
  return v;
end $$;

-- Νέα παραγγελία. Οι τιμές υπολογίζονται εδώ από τον κατάλογο, όχι από το κινητό του πελάτη.
-- p_lines: [{"id":"esp","qty":1,"sel":[1,0]}]  (sel = επιλογή ανά ομάδα επιλογών του είδους)
create or replace function public.place_order(p_lines jsonb, p_mode text, p_pickup text, p_note text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_p public.profiles; v_item public.menu_items; v_o public.orders;
  v_line jsonb; v_g jsonb; v_out jsonb := '[]'::jsonb;
  v_qty int; v_i int; v_idx int;
  v_unit numeric; v_sub numeric := 0; v_best numeric := 0; v_free numeric := 0;
  v_coffees int := 0; v_opts text[];
begin
  select * into v_p from public.profiles where id = v_uid for update;
  if not found then raise exception 'NO_PROFILE'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 30 then
    raise exception 'BAD_CART';
  end if;
  if p_mode not in ('take','sit') then raise exception 'BAD_MODE'; end if;
  if (select count(*) from public.orders where customer_id = v_uid and status in ('new','making','ready')) >= 5 then
    raise exception 'TOO_MANY_OPEN';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_item from public.menu_items where id = v_line->>'id' and active;
    if not found then raise exception 'ITEM_UNAVAILABLE'; end if;
    v_qty := (v_line->>'qty')::int;
    if v_qty is null or v_qty < 1 or v_qty > 20 then raise exception 'BAD_QTY'; end if;
    v_unit := v_item.price; v_opts := '{}';
    for v_i in 0 .. jsonb_array_length(v_item.groups) - 1 loop
      v_g := v_item.groups->v_i;
      v_idx := coalesce(((v_line->'sel')->>v_i)::int, 0);
      if v_idx < 0 or v_idx >= jsonb_array_length(v_g->'c') then raise exception 'BAD_OPTION'; end if;
      v_unit := v_unit + (((v_g->'c')->v_idx)->>1)::numeric;
      v_opts := v_opts || (((v_g->'c')->v_idx)->>0);
    end loop;
    v_sub := v_sub + v_unit * v_qty;
    if v_item.coffee then v_coffees := v_coffees + v_qty; v_best := greatest(v_best, v_unit); end if;
    v_out := v_out || jsonb_build_object('name', v_item.name, 'qty', v_qty, 'opts', array_to_string(v_opts, ', '), 'unit', v_unit, 'coffee', v_item.coffee);
  end loop;

  if v_p.stamps >= 5 and v_coffees > 0 then
    v_free := v_best;
    update public.profiles set stamps = stamps - 5 where id = v_uid;
  end if;

  insert into public.orders (customer_id, customer_name, customer_phone, lines, total, coffees, free_used, mode, pickup, note)
  values (v_uid, v_p.name, v_p.phone, v_out, v_sub - v_free, v_coffees, v_free > 0, p_mode, left(coalesce(p_pickup, ''), 40), nullif(left(btrim(coalesce(p_note, '')), 200), ''))
  returning * into v_o;
  return v_o;
end $$;

-- Αλλαγή κατάστασης από το ταμείο. Οι σφραγίδες μπαίνουν όταν η παραγγελία παραδοθεί.
create or replace function public.set_order_status(p_id bigint, p_status text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare v_o public.orders;
begin
  if not public.is_staff() then raise exception 'NOT_STAFF'; end if;
  if p_status not in ('making','ready','done','cancel') then raise exception 'BAD_STATUS'; end if;
  select * into v_o from public.orders where id = p_id for update;
  if not found then raise exception 'NO_ORDER'; end if;
  if v_o.status in ('done','cancel') then raise exception 'ORDER_CLOSED'; end if;
  if p_status = 'done' then
    update public.profiles set stamps = stamps + v_o.coffees - (case when v_o.free_used then 1 else 0 end),
      free_redeemed = free_redeemed + (case when v_o.free_used then 1 else 0 end)
    where id = v_o.customer_id;
  elsif p_status = 'cancel' and v_o.free_used then
    update public.profiles set stamps = stamps + 5 where id = v_o.customer_id;
  end if;
  update public.orders set status = p_status where id = p_id returning * into v_o;
  return v_o;
end $$;

revoke execute on function public.save_profile(text, text, text, boolean, boolean) from public, anon;
revoke execute on function public.set_consent(boolean, boolean) from public, anon;
revoke execute on function public.place_order(jsonb, text, text, text) from public, anon;
revoke execute on function public.set_order_status(bigint, text) from public, anon;
grant execute on function public.save_profile(text, text, text, boolean, boolean) to authenticated;
grant execute on function public.set_consent(boolean, boolean) to authenticated;
grant execute on function public.place_order(jsonb, text, text, text) to authenticated;
grant execute on function public.set_order_status(bigint, text) to authenticated;

-- 15/12/2026: ρόλοι (customer, staff, kitchen, admin). Προϊόντα και τιμές αλλάζει μόνο ο admin, το προσωπικό μόνο τη διαθεσιμότητα.
alter table public.profiles add column role text not null default 'customer' check (role in ('customer','staff','kitchen','admin'));
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
$$;
drop policy menu_staff_insert on public.menu_items;
drop policy menu_staff_update on public.menu_items;
drop policy menu_staff_delete on public.menu_items;
create policy menu_admin_insert on public.menu_items for insert to authenticated with check (public.is_admin());
create policy menu_admin_update on public.menu_items for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy menu_admin_delete on public.menu_items for delete to authenticated using (public.is_admin());
create or replace function public.set_item_active(p_id text, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'NOT_STAFF'; end if;
  update public.menu_items set active = coalesce(p_active, true) where id = p_id;
end $$;
revoke execute on function public.set_item_active(text, boolean) from public, anon;
grant execute on function public.set_item_active(text, boolean) to authenticated;

-- 15/12/2026: υλικά, ιστορικό τιμών αγοράς, συνταγές και margin.
-- Πίνακες materials, material_prices, recipe_lines, στήλη menu_items.vat και οι συναρτήσεις
-- lg_refresh_material, lg_ingest_price, lg_price_as_of, lg_product_margins, product_margins
-- εφαρμόστηκαν με το migration "materials_recipes_margins" στο project Low Grass.
-- Τα υλικά και οι τιμές φορτώθηκαν από τα τιμολόγια του καταστήματος Low Grass στο Casino Shift Master.

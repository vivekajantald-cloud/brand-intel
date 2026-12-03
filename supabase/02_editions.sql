-- ============================================================================
-- Brand Intel · Phase 2 · Editions, Product IDs, fixes, formulation settings
-- An "edition" = one uploaded Active Product List (e.g. 15 Aug 26, 31 Aug 26).
-- ============================================================================

-- ---------- Settings (formulation words, full names, read-as rules) ----------
create table if not exists public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id)
);

-- ---------- Fixes made on the page (re-applied every edition) ----------
create table if not exists public.name_fixes (           -- keyed by the original pack name
  pack_name   text primary key,
  data        jsonb not null,                            -- {brand, form, strength, pack, packNote}
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id)
);
create table if not exists public.comp_fixes (           -- keyed by the original composition (normalised)
  comp_key    text primary key,
  items       jsonb not null,                            -- [{name, strength, role, blend}]
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id)
);
create table if not exists public.ok_marks (             -- issues someone marked OK
  issue_key   text primary key,
  marked_at   timestamptz not null default now(),
  marked_by   uuid references auth.users(id)
);

-- ---------- Uploaded files ----------
create table if not exists public.uploads (
  edition_date date primary key,
  label        text not null,                            -- e.g. "15 Aug 26"
  file_name    text not null,
  storage_path text not null,
  row_count    int,
  uploaded_at  timestamptz not null default now(),
  uploaded_by  uuid references auth.users(id)
);

-- ---------- Finalised editions ----------
create table if not exists public.editions (
  edition_date  date primary key references public.uploads(edition_date),
  label         text not null,
  file_name     text not null,
  finalised_at  timestamptz not null default now(),
  finalised_by  uuid references auth.users(id),
  product_count int not null default 0,
  ingredient_count int not null default 0,
  open_issues   int not null default 0,
  summary       jsonb not null default '{}'::jsonb,       -- {changes:{created,retired,inactive,reactivated}, cmp:{moves,brandMoves,prices}}
  ids_before    jsonb not null default '[]'::jsonb        -- Product ID state before this edition (allows re-finalising the latest one)
);

-- ---------- Permanent Product IDs ----------
create table if not exists public.product_ids (
  id           text primary key,                          -- FL-000001
  key          text not null,                             -- SAP + original pack name + original composition
  sap          text,
  brand        text,
  form         text,
  strength     text,
  pack         text,
  pack_name    text,
  status       text not null default 'Active' check (status in ('Active','Inactive','Retired')),
  created      date,
  replaced_by  text,
  replaces     text,
  timeline     jsonb not null default '[]'::jsonb
);
create index if not exists product_ids_sap_idx on public.product_ids (sap);
create index if not exists product_ids_key_idx on public.product_ids (key);

-- ---------- What each finalised edition contained ----------
create table if not exists public.edition_products (
  edition_date date not null references public.editions(edition_date) on delete cascade,
  product_id   text not null,
  row_no       int,
  sap          text, pack_name text, brand text, form text, form_code text, release text,
  strength     text, pack text, pack_note text,
  division     text, category text, segment text, hsn text, pack_config text,
  gst_rate     numeric, gst numeric, pts numeric, ptr numeric, mrp numeric,
  composition  text,
  merged_from  jsonb,
  review_status text,
  primary key (edition_date, product_id)
);
create index if not exists edition_products_brand_idx on public.edition_products (brand);

create table if not exists public.edition_ingredients (
  edition_date date not null references public.editions(edition_date) on delete cascade,
  product_id   text not null,
  n            int not null,
  name         text, strength text, role text, blend text, ingredient_key text, source text,
  primary key (edition_date, product_id, n)
);
create index if not exists edition_ingredients_key_idx on public.edition_ingredients (ingredient_key);

create table if not exists public.edition_issues (
  edition_date date not null references public.editions(edition_date) on delete cascade,
  product_id   text,
  row_no       int,
  type         text, msg text, issue_key text, ok boolean not null default false
);
create index if not exists edition_issues_ed_idx on public.edition_issues (edition_date);

-- ============================================================================
-- Automatic logging of fixes and settings changes
-- ============================================================================
create or replace function public.log_fix_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text; v_action text; v_id text; v_details jsonb := '{}'::jsonb;
begin
  select user_code into v_code from public.profiles where id = auth.uid();
  if tg_table_name = 'name_fixes' then
    v_id := coalesce(new.pack_name, old.pack_name);
    v_action := case tg_op when 'DELETE' then 'fix.name.remove' else 'fix.name.save' end;
    if tg_op <> 'DELETE' then v_details := jsonb_build_object('new', new.data) || case when tg_op = 'UPDATE' then jsonb_build_object('old', old.data) else '{}'::jsonb end; end if;
  elsif tg_table_name = 'comp_fixes' then
    v_id := left(coalesce(new.comp_key, old.comp_key), 200);
    v_action := case tg_op when 'DELETE' then 'fix.comp.remove' else 'fix.comp.save' end;
    if tg_op <> 'DELETE' then v_details := jsonb_build_object('rows', jsonb_array_length(new.items)); end if;
  elsif tg_table_name = 'ok_marks' then
    v_id := left(coalesce(new.issue_key, old.issue_key), 200);
    v_action := case tg_op when 'DELETE' then 'issue.reopen' else 'issue.ok' end;
  elsif tg_table_name = 'app_settings' then
    v_id := coalesce(new.key, old.key);
    v_action := 'settings.change';
    if tg_op = 'UPDATE' then v_details := jsonb_build_object('old', old.value, 'new', new.value); else v_details := jsonb_build_object('new', new.value); end if;
  end if;
  insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
  values (auth.uid(), coalesce(v_code, 'system'), v_action, tg_table_name, v_id, v_details);
  return coalesce(new, old);
end $$;

drop trigger if exists name_fixes_audit on public.name_fixes;
create trigger name_fixes_audit after insert or update or delete on public.name_fixes for each row execute function public.log_fix_change();
drop trigger if exists comp_fixes_audit on public.comp_fixes;
create trigger comp_fixes_audit after insert or update or delete on public.comp_fixes for each row execute function public.log_fix_change();
drop trigger if exists ok_marks_audit on public.ok_marks;
create trigger ok_marks_audit after insert or delete on public.ok_marks for each row execute function public.log_fix_change();
drop trigger if exists app_settings_audit on public.app_settings;
create trigger app_settings_audit after insert or update on public.app_settings for each row execute function public.log_fix_change();

-- stamp who/when on fix rows
create or replace function public.stamp_updated()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists name_fixes_stamp on public.name_fixes;
create trigger name_fixes_stamp before insert or update on public.name_fixes for each row execute function public.stamp_updated();
drop trigger if exists comp_fixes_stamp on public.comp_fixes;
create trigger comp_fixes_stamp before insert or update on public.comp_fixes for each row execute function public.stamp_updated();
drop trigger if exists app_settings_stamp on public.app_settings;
create trigger app_settings_stamp before insert or update on public.app_settings for each row execute function public.stamp_updated();
create or replace function public.stamp_marked()
returns trigger language plpgsql set search_path = public as $$
begin new.marked_at := now(); new.marked_by := auth.uid(); return new; end $$;
drop trigger if exists ok_marks_stamp on public.ok_marks;
create trigger ok_marks_stamp before insert on public.ok_marks for each row execute function public.stamp_marked();

-- ============================================================================
-- Upload: record a file (Admin only). Re-uploading a date replaces the file
-- unless that edition is finalised and is not the latest one.
-- ============================================================================
create or replace function public.register_upload(p_date date, p_label text, p_file_name text, p_path text, p_rows int)
returns void language plpgsql security definer set search_path = public as $$
declare v_latest date;
begin
  if not public.is_admin() then raise exception 'Only an Admin can upload.'; end if;
  select max(edition_date) into v_latest from public.editions;
  if v_latest is not null and p_date < v_latest then
    raise exception 'The % list is older than the latest finalised list (%). Lists must be added in date order.', p_label, to_char(v_latest, 'DD Mon YY');
  end if;
  insert into public.uploads (edition_date, label, file_name, storage_path, row_count, uploaded_by)
  values (p_date, p_label, p_file_name, p_path, p_rows, auth.uid())
  on conflict (edition_date) do update set label = excluded.label, file_name = excluded.file_name, storage_path = excluded.storage_path,
    row_count = excluded.row_count, uploaded_at = now(), uploaded_by = auth.uid();
  perform public.log_event('upload', 'edition', p_label, jsonb_build_object('file', p_file_name, 'rows', p_rows));
end $$;

-- ============================================================================
-- Finalise: store one edition atomically (Admin only).
-- The app computes the result (same rules everywhere) and sends it here.
-- ============================================================================
create or replace function public.finalise_edition(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_date date := (p->>'edition_date')::date;
  v_latest date;
  v_before jsonb;
begin
  if not public.is_admin() then raise exception 'Only an Admin can finalise.'; end if;
  if not exists (select 1 from public.uploads where edition_date = v_date) then raise exception 'Upload the file first.'; end if;
  select max(edition_date) into v_latest from public.editions;
  if v_latest is not null and v_date < v_latest then
    raise exception 'Only the latest list can be finalised again. % is older than %.', to_char(v_date, 'DD Mon YY'), to_char(v_latest, 'DD Mon YY');
  end if;

  if v_latest is not null and v_date = v_latest then
    -- re-finalising the latest edition: put Product IDs back to how they were before it
    select ids_before into v_before from public.editions where edition_date = v_date;
    delete from public.product_ids;
    insert into public.product_ids select * from jsonb_populate_recordset(null::public.product_ids, v_before);
    delete from public.editions where edition_date = v_date;   -- cascades to its products/ingredients/issues
  end if;

  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_before from public.product_ids t;

  delete from public.product_ids;
  insert into public.product_ids select * from jsonb_populate_recordset(null::public.product_ids, p->'ids');

  insert into public.editions (edition_date, label, file_name, finalised_by, product_count, ingredient_count, open_issues, summary, ids_before)
  values (v_date, p->>'label', p->>'file_name', auth.uid(),
          jsonb_array_length(p->'products'), jsonb_array_length(p->'ingredients'), (p->>'open_issues')::int,
          coalesce(p->'summary', '{}'::jsonb), v_before);

  insert into public.edition_products
  select v_date, x.product_id, x.row_no, x.sap, x.pack_name, x.brand, x.form, x.form_code, x.release, x.strength, x.pack, x.pack_note,
         x.division, x.category, x.segment, x.hsn, x.pack_config, x.gst_rate, x.gst, x.pts, x.ptr, x.mrp, x.composition, x.merged_from, x.review_status
  from jsonb_to_recordset(p->'products') as x(product_id text, row_no int, sap text, pack_name text, brand text, form text, form_code text, release text,
       strength text, pack text, pack_note text, division text, category text, segment text, hsn text, pack_config text,
       gst_rate numeric, gst numeric, pts numeric, ptr numeric, mrp numeric, composition text, merged_from jsonb, review_status text);

  insert into public.edition_ingredients
  select v_date, x.product_id, x.n, x.name, x.strength, x.role, x.blend, x.ingredient_key, x.source
  from jsonb_to_recordset(p->'ingredients') as x(product_id text, n int, name text, strength text, role text, blend text, ingredient_key text, source text);

  insert into public.edition_issues (edition_date, product_id, row_no, type, msg, issue_key, ok)
  select v_date, x.product_id, x.row_no, x.type, x.msg, x.issue_key, coalesce(x.ok, false)
  from jsonb_to_recordset(p->'issues') as x(product_id text, row_no int, type text, msg text, issue_key text, ok boolean);

  perform public.log_event('edition.finalise', 'edition', p->>'label',
    jsonb_build_object('products', jsonb_array_length(p->'products'), 'open_issues', (p->>'open_issues')::int,
                       'new_ids', jsonb_array_length(coalesce(p->'summary'->'changes'->'created', '[]'::jsonb))));
end $$;

-- ============================================================================
-- Security
-- ============================================================================
alter table public.app_settings        enable row level security;
alter table public.name_fixes          enable row level security;
alter table public.comp_fixes          enable row level security;
alter table public.ok_marks            enable row level security;
alter table public.uploads             enable row level security;
alter table public.editions            enable row level security;
alter table public.product_ids         enable row level security;
alter table public.edition_products    enable row level security;
alter table public.edition_ingredients enable row level security;
alter table public.edition_issues      enable row level security;

do $$
declare t text;
begin
  -- everyone signed in and active can read all of these
  foreach t in array array['app_settings','name_fixes','comp_fixes','ok_marks','uploads','editions','product_ids','edition_products','edition_ingredients','edition_issues'] loop
    execute format('drop policy if exists "read: active users" on public.%I', t);
    execute format('create policy "read: active users" on public.%I for select to authenticated using (public.is_active_user())', t);
  end loop;
  -- trainers and admins can make fixes
  foreach t in array array['name_fixes','comp_fixes','ok_marks'] loop
    execute format('drop policy if exists "write: active users" on public.%I', t);
    execute format('create policy "write: active users" on public.%I for all to authenticated using (public.is_active_user()) with check (public.is_active_user())', t);
  end loop;
end $$;

drop policy if exists "write: admins" on public.app_settings;
create policy "write: admins" on public.app_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.app_settings, public.name_fixes, public.comp_fixes, public.ok_marks, public.uploads, public.editions,
  public.product_ids, public.edition_products, public.edition_ingredients, public.edition_issues from anon, authenticated;
grant select on public.app_settings, public.name_fixes, public.comp_fixes, public.ok_marks, public.uploads, public.editions,
  public.product_ids, public.edition_products, public.edition_ingredients, public.edition_issues to authenticated;
grant insert, update, delete on public.name_fixes, public.comp_fixes, public.ok_marks to authenticated;
grant insert, update on public.app_settings to authenticated;

revoke all on function public.register_upload(date, text, text, text, int), public.finalise_edition(jsonb) from public, anon;
grant execute on function public.register_upload(date, text, text, text, int), public.finalise_edition(jsonb) to authenticated;
revoke all on function public.log_fix_change(), public.stamp_updated(), public.stamp_marked() from public, anon, authenticated;

-- ---------- Private file storage for the original Excel files ----------
insert into storage.buckets (id, name, public) values ('uploads', 'uploads', false) on conflict (id) do nothing;
drop policy if exists "uploads: active users read" on storage.objects;
create policy "uploads: active users read" on storage.objects for select to authenticated using (bucket_id = 'uploads' and public.is_active_user());
drop policy if exists "uploads: admins write" on storage.objects;
create policy "uploads: admins write" on storage.objects for insert to authenticated with check (bucket_id = 'uploads' and public.is_admin());
drop policy if exists "uploads: admins update" on storage.objects;
create policy "uploads: admins update" on storage.objects for update to authenticated using (bucket_id = 'uploads' and public.is_admin());

-- ---------- Default formulation settings ----------
insert into public.app_settings (key, value) values ('formulations', '{"forms":["EYE DROPS","EYE OINTMENT","EYE GEL","MOUTH WASH","MOUTHWASH","GEL TOOTH PASTE","TOOTH PASTE","PWDR FOR ORL SUSP","SUSP","LOZENGES","BAR","FACE WASH GEL","FACE WASH","GEL CREAM","CLEANSER GEL","HAIR SERUM","TAB","CAP","INJ","INJECTION","CREAM","GEL","LOTION","OINTMENT","SERUM","POWDER","SHAMPOO","SOAP","SOLUTION","SYRUP","LIQUID","BOLUS","KIT","CT"],"aliases":{"CAPS":"CAP"},"names":{}}'::jsonb) on conflict (key) do nothing;

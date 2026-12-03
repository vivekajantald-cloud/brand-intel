-- ============================================================================
-- Brand Intel · Phase 3 · Brand fields, values (brand / pack / molecule), molecule library
-- ============================================================================

-- ---------- Field definitions (managed by Admin) ----------
create table if not exists public.brand_fields (
  id          uuid primary key default gen_random_uuid(),
  label       text not null check (length(trim(label)) between 1 and 80),
  level       text not null check (level in ('brand','pack','molecule')),
  type        text not null check (type in ('text','longtext','dropdown','multi','number','date','yesno','link')),
  options     jsonb not null default '[]'::jsonb,          -- choices for dropdown / multi
  required    boolean not null default false,
  help        text,
  sort        int not null default 0,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id)
);

-- ---------- Values. entity = brand name / Product ID (FL-…) / molecule key ----------
create table if not exists public.field_values (
  level       text not null check (level in ('brand','pack','molecule')),
  entity      text not null,
  field_id    uuid not null references public.brand_fields(id) on delete cascade,
  value       jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id),
  primary key (level, entity, field_id)
);
create index if not exists field_values_field_idx on public.field_values (field_id);

-- ---------- Per-field history (written only by trigger) ----------
create table if not exists public.field_history (
  id          bigint generated always as identity primary key,
  level       text not null,
  entity      text not null,
  field_id    uuid not null,
  field_label text,
  old_value   jsonb,
  new_value   jsonb,
  changed_at  timestamptz not null default now(),
  changed_by  uuid,
  user_code   text
);
create index if not exists field_history_entity_idx on public.field_history (level, entity, changed_at desc);

-- ---------- Molecule library: preferred names + merges of name variants ----------
create table if not exists public.molecules (
  key          text primary key,                          -- ingredient key from the splitter
  name         text,                                      -- preferred display name (optional)
  merged_into  text,                                      -- key of the molecule this variant belongs to
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id),
  check (merged_into is null or merged_into <> key)
);

-- ============================================================================
-- Stamps, history and activity log
-- ============================================================================
drop trigger if exists brand_fields_stamp on public.brand_fields;
create trigger brand_fields_stamp before insert or update on public.brand_fields for each row execute function public.stamp_updated();
drop trigger if exists field_values_stamp on public.field_values;
create trigger field_values_stamp before insert or update on public.field_values for each row execute function public.stamp_updated();
drop trigger if exists molecules_stamp on public.molecules;
create trigger molecules_stamp before insert or update on public.molecules for each row execute function public.stamp_updated();

create or replace function public.log_brand_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text; v_label text;
begin
  select user_code into v_code from public.profiles where id = auth.uid();
  if tg_table_name = 'field_values' then
    select label into v_label from public.brand_fields where id = coalesce(new.field_id, old.field_id);
    if tg_op = 'UPDATE' and new.value is not distinct from old.value then return new; end if;
    insert into public.field_history (level, entity, field_id, field_label, old_value, new_value, changed_by, user_code)
    values (coalesce(new.level, old.level), coalesce(new.entity, old.entity), coalesce(new.field_id, old.field_id), v_label,
            case when tg_op = 'INSERT' then null else old.value end, case when tg_op = 'DELETE' then null else new.value end, auth.uid(), coalesce(v_code, 'system'));
    insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
    values (auth.uid(), coalesce(v_code, 'system'), case tg_op when 'DELETE' then 'brandinfo.clear' else 'brandinfo.save' end,
            coalesce(new.level, old.level), coalesce(new.entity, old.entity),
            jsonb_build_object('field', v_label, 'old', case when tg_op = 'INSERT' then null else old.value end, 'new', case when tg_op = 'DELETE' then null else new.value end));
  elsif tg_table_name = 'brand_fields' then
    insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
    values (auth.uid(), coalesce(v_code, 'system'),
            case when tg_op = 'INSERT' then 'field.add' when tg_op = 'DELETE' then 'field.delete'
                 when new.archived and not old.archived then 'field.archive' when old.archived and not new.archived then 'field.restore' else 'field.edit' end,
            'brand_field', coalesce(new.label, old.label),
            case when tg_op = 'UPDATE' then jsonb_build_object('old', to_jsonb(old) - 'updated_at' - 'updated_by', 'new', to_jsonb(new) - 'updated_at' - 'updated_by')
                 else jsonb_build_object('field', to_jsonb(coalesce(new, old)) - 'updated_at' - 'updated_by') end);
  elsif tg_table_name = 'molecules' then
    insert into public.activity_log (user_id, user_code, action, entity, entity_id, details)
    values (auth.uid(), coalesce(v_code, 'system'),
            case when tg_op = 'DELETE' then 'molecule.reset'
                 when new.merged_into is not null and (tg_op = 'INSERT' or old.merged_into is distinct from new.merged_into) then 'molecule.merge'
                 when tg_op = 'UPDATE' and old.merged_into is not null and new.merged_into is null then 'molecule.unmerge'
                 else 'molecule.rename' end,
            'molecule', coalesce(new.key, old.key),
            jsonb_build_object('name', coalesce(new.name, old.name), 'merged_into', case when tg_op = 'DELETE' then old.merged_into else new.merged_into end));
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists field_values_audit on public.field_values;
create trigger field_values_audit after insert or update or delete on public.field_values for each row execute function public.log_brand_change();
drop trigger if exists brand_fields_audit on public.brand_fields;
create trigger brand_fields_audit after insert or update or delete on public.brand_fields for each row execute function public.log_brand_change();
drop trigger if exists molecules_audit on public.molecules;
create trigger molecules_audit after insert or update or delete on public.molecules for each row execute function public.log_brand_change();

-- Merge a molecule variant into another (Admin). Moves its molecule-level values if the target has none.
create or replace function public.merge_molecule(p_from text, p_to text)
returns void language plpgsql security definer set search_path = public as $$
declare v_root text := p_to; v_next text; v_guard int := 0;
begin
  if not public.is_admin() then raise exception 'Only an Admin can merge molecules.'; end if;
  if p_from = p_to then raise exception 'Pick two different molecules.'; end if;
  -- follow the target to its final molecule; refuse loops
  loop
    select merged_into into v_next from public.molecules where key = v_root;
    exit when v_next is null;
    v_root := v_next; v_guard := v_guard + 1;
    if v_root = p_from or v_guard > 50 then raise exception 'That merge would go round in a circle.'; end if;
  end loop;
  insert into public.molecules (key, merged_into) values (p_from, v_root)
    on conflict (key) do update set merged_into = excluded.merged_into;
  -- anything that pointed at p_from now points at the root
  update public.molecules set merged_into = v_root where merged_into = p_from;
  -- carry over molecule-level values the target doesn't have yet
  insert into public.field_values (level, entity, field_id, value)
    select 'molecule', v_root, fv.field_id, fv.value from public.field_values fv
    where fv.level = 'molecule' and fv.entity = p_from
    on conflict (level, entity, field_id) do nothing;
  delete from public.field_values where level = 'molecule' and entity = p_from;
end $$;

create or replace function public.unmerge_molecule(p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an Admin can undo a merge.'; end if;
  update public.molecules set merged_into = null where key = p_key;
end $$;

-- ============================================================================
-- Security
-- ============================================================================
alter table public.brand_fields enable row level security;
alter table public.field_values enable row level security;
alter table public.field_history enable row level security;
alter table public.molecules enable row level security;

drop policy if exists "read: active users" on public.brand_fields;
create policy "read: active users" on public.brand_fields for select to authenticated using (public.is_active_user());
drop policy if exists "write: admins" on public.brand_fields;
create policy "write: admins" on public.brand_fields for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "read: active users" on public.field_values;
create policy "read: active users" on public.field_values for select to authenticated using (public.is_active_user());
drop policy if exists "write: active users" on public.field_values;
create policy "write: active users" on public.field_values for all to authenticated using (public.is_active_user()) with check (public.is_active_user());

drop policy if exists "read: active users" on public.field_history;
create policy "read: active users" on public.field_history for select to authenticated using (public.is_active_user());

drop policy if exists "read: active users" on public.molecules;
create policy "read: active users" on public.molecules for select to authenticated using (public.is_active_user());
drop policy if exists "write: admins" on public.molecules;
create policy "write: admins" on public.molecules for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.brand_fields, public.field_values, public.field_history, public.molecules to authenticated;
grant insert, update, delete on public.brand_fields, public.field_values, public.molecules to authenticated;
grant execute on function public.merge_molecule(text, text), public.unmerge_molecule(text) to authenticated;
revoke all on function public.log_brand_change() from public, anon, authenticated;
revoke all on function public.merge_molecule(text, text), public.unmerge_molecule(text) from public, anon;
grant execute on function public.merge_molecule(text, text), public.unmerge_molecule(text) to authenticated;

-- ============================================================================
-- Starter fields (Admin can rename, reorder, archive or delete)
-- ============================================================================
insert into public.brand_fields (label, level, type, options, required, help, sort)
select * from (values
  ('Therapeutic area', 'brand', 'dropdown', '["Diabetes","Cardiology","Dermatology","Ophthalmology","Women''s health","Urology","Respiratory","Pain & inflammation","Gastro","Nutrition","Anti-infective","Neurology","Other"]'::jsonb, true, 'Main area this brand is promoted in.', 10),
  ('Route', 'brand', 'dropdown', '["Oral","Topical","Injection","Inhalation","Ophthalmic","Nasal","Otic","Vaginal","Rectal"]'::jsonb, true, 'How the product is taken or applied.', 20),
  ('Indications', 'brand', 'longtext', '[]'::jsonb, false, 'What the brand is used for, as per the label.', 30),
  ('Key selling points (USP)', 'brand', 'longtext', '[]'::jsonb, false, 'Two or three points a rep should remember.', 40),
  ('Training notes', 'brand', 'longtext', '[]'::jsonb, false, null, 50),
  ('Pharmacological / functional class', 'molecule', 'text', '[]'::jsonb, true, 'e.g. SGLT2 inhibitor, DPP-4 inhibitor, Humectant. Filled once per molecule and shown on every brand.', 10),
  ('Innovator company', 'molecule', 'text', '[]'::jsonb, true, 'Company that first developed the molecule.', 20),
  ('Mechanism of action', 'molecule', 'longtext', '[]'::jsonb, false, null, 30),
  ('SKU notes', 'pack', 'text', '[]'::jsonb, false, 'Anything specific to this SKU (e.g. launch SKU, sample SKU).', 10)
) v(label, level, type, options, required, help, sort)
where not exists (select 1 from public.brand_fields);

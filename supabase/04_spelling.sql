-- ============================================================================
-- Brand Intel · Phase 4 · Molecule spelling check
-- One row per molecule: the result of the spelling check against IP / INN names
-- (via the US NLM RxNorm service and the AI fill-in file) and what the Admin decided.
-- Accepting a correction renames the molecule (molecules.name); the original spelling
-- from the list stays as the molecule key, so the correction carries to every list.
-- ============================================================================

create table if not exists public.molecule_spelling (
  key            text primary key,                 -- molecule key (as written in the list)
  name_checked   text not null,                    -- the name that was checked
  status         text not null check (status in ('correct','suggested','notfound','accepted','edited','kept')),
  suggestion     text,                             -- suggested / applied spelling
  source         text,                             -- e.g. "RxNorm (US NLM), IP spelling", "AI file: WHO INN"
  previous_name  text,                             -- the shown name before an accepted / edited correction
  checked_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references auth.users(id),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id)
);

drop trigger if exists molecule_spelling_stamp on public.molecule_spelling;
create trigger molecule_spelling_stamp before insert or update on public.molecule_spelling
  for each row execute function public.stamp_updated();

alter table public.molecule_spelling enable row level security;
drop policy if exists "read: active users" on public.molecule_spelling;
create policy "read: active users" on public.molecule_spelling for select to authenticated using (public.is_active_user());
drop policy if exists "write: admins" on public.molecule_spelling;
create policy "write: admins" on public.molecule_spelling for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.molecule_spelling to authenticated;

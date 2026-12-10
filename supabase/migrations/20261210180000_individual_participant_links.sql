alter table public.participants
  add column if not exists access_token text;

update public.participants
set access_token = replace(gen_random_uuid()::text, '-', '')
where access_token is null;

alter table public.participants alter column access_token set not null;
create unique index if not exists participants_access_token_uq
  on public.participants(access_token);

-- Amigo Oculto: esquema, RLS e funções atômicas.
-- Todo acesso é feito pela Edge Function com a service_role key; o público (anon/authenticated)
-- não tem NENHUM acesso direto às tabelas ou funções.

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (char_length(name) between 2 and 80),
  event_date date,
  suggested_value text check (char_length(suggested_value) <= 40),
  rules text check (char_length(rules) <= 1000),
  admin_token_hash text not null,
  drawn_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  name_norm text not null,
  phone text,                       -- E.164, preenchido só após verificação
  verified_at timestamptz,
  session_hash text,
  session_expires_at timestamptz,
  sms_status text not null default 'pending' check (sms_status in ('pending', 'sent', 'failed')),
  sms_error text,
  created_at timestamptz not null default now(),
  unique (group_id, name_norm)
);
-- Um telefone só pode estar associado a um participante por grupo.
create unique index participants_group_phone_uq on public.participants (group_id, phone) where phone is not null;
create unique index participants_session_uq on public.participants (session_hash) where session_hash is not null;

create table public.assignments (
  group_id uuid not null references public.groups(id) on delete cascade,
  giver_id uuid primary key references public.participants(id) on delete cascade,
  receiver_id uuid not null unique references public.participants(id) on delete cascade, -- cada pessoa é sorteada uma vez
  check (giver_id <> receiver_id)                                                         -- ninguém tira a si mesmo
);

create table public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  phone text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index otp_codes_participant_idx on public.otp_codes (participant_id, created_at desc);

create table public.rate_events (
  key text not null,
  created_at timestamptz not null default now()
);
create index rate_events_key_idx on public.rate_events (key, created_at);
create index rate_events_created_idx on public.rate_events (created_at);

-- RLS ligado e sem políticas: nega tudo para anon/authenticated. service_role ignora RLS.
alter table public.groups enable row level security;
alter table public.participants enable row level security;
alter table public.assignments enable row level security;
alter table public.otp_codes enable row level security;
alter table public.rate_events enable row level security;
revoke all on all tables in schema public from anon, authenticated;

-- ---------- Travas de integridade (valem mesmo para a service_role) ----------

create function public.lock_participants_after_draw() returns trigger
language plpgsql as $$
declare gid uuid;
begin
  gid := case when tg_op = 'INSERT' then new.group_id else old.group_id end;
  if tg_op = 'UPDATE' and new.name_norm = old.name_norm and new.group_id = old.group_id then
    return new;
  end if;
  if exists (select 1 from public.groups where id = gid and drawn_at is not null) then
    raise exception 'Sorteio já realizado: participantes não podem ser alterados.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger participants_lock
before insert or update or delete on public.participants
for each row execute function public.lock_participants_after_draw();

create function public.assignments_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'Atribuições do sorteio são imutáveis.' using errcode = 'P0001';
end $$;

create trigger assignments_no_update before update on public.assignments
for each row execute function public.assignments_immutable();

create function public.groups_keep_draw() returns trigger
language plpgsql as $$
begin
  if old.drawn_at is not null and new.drawn_at is distinct from old.drawn_at then
    raise exception 'O sorteio não pode ser refeito.' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger groups_keep_draw before update on public.groups
for each row execute function public.groups_keep_draw();

-- ---------- Funções atômicas chamadas pela Edge Function ----------

create function public.start_draw(p_group uuid, p_pairs jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_drawn timestamptz; v_count int;
begin
  select drawn_at into v_drawn from groups where id = p_group for update;
  if not found then raise exception 'Grupo inexistente'; end if;
  if v_drawn is not null then return false; end if;

  select count(*) into v_count from participants where group_id = p_group;
  if v_count < 3 or jsonb_array_length(p_pairs) <> v_count then
    raise exception 'Distribuição incompleta';
  end if;

  insert into assignments (group_id, giver_id, receiver_id)
  select p_group, (e->>'giver')::uuid, (e->>'receiver')::uuid from jsonb_array_elements(p_pairs) e;

  if (select count(*) from assignments a join participants p on p.id = a.giver_id
      where a.group_id = p_group and p.group_id = p_group) <> v_count then
    raise exception 'Distribuição inválida';
  end if;

  update groups set drawn_at = now() where id = p_group;
  return true;
end $$;

create function public.rate_limit_hit(p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = public as $$
declare c int;
begin
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from rate_events where created_at < now() - interval '1 day' and key = p_key;
  select count(*) into c from rate_events where key = p_key and created_at > now() - make_interval(secs => p_window_seconds);
  if c >= p_max then return false; end if;
  insert into rate_events (key) values (p_key);
  return true;
end $$;

create function public.otp_create(p_participant uuid, p_phone text, p_hash text, p_ttl_seconds int) returns void
language sql security definer set search_path = public as $$
  update otp_codes set consumed_at = now() where participant_id = p_participant and consumed_at is null;
  insert into otp_codes (participant_id, phone, code_hash, expires_at)
  values (p_participant, p_phone, p_hash, now() + make_interval(secs => p_ttl_seconds));
$$;

create function public.otp_check(p_id uuid, p_hash text) returns text
language plpgsql security definer set search_path = public as $$
declare r otp_codes;
begin
  select * into r from otp_codes where id = p_id for update;
  if not found or r.consumed_at is not null or r.expires_at < now() then return 'expired'; end if;
  if r.attempts >= 5 then return 'locked'; end if;
  update otp_codes set attempts = attempts + 1 where id = p_id;
  if r.code_hash = p_hash then
    update otp_codes set consumed_at = now() where id = p_id;
    return 'ok';
  end if;
  return 'invalid';
end $$;

create function public.claim_participant(p_participant uuid, p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update participants set phone = p_phone, verified_at = coalesce(verified_at, now())
  where id = p_participant and (phone is null or phone = p_phone);
  return found;
exception when unique_violation then
  return false;
end $$;

revoke all on function public.start_draw(uuid, jsonb), public.rate_limit_hit(text, int, int),
  public.otp_create(uuid, text, text, int), public.otp_check(uuid, text), public.claim_participant(uuid, text)
  from public, anon, authenticated;
grant execute on function public.start_draw(uuid, jsonb), public.rate_limit_hit(text, int, int),
  public.otp_create(uuid, text, text, int), public.otp_check(uuid, text), public.claim_participant(uuid, text)
  to service_role;

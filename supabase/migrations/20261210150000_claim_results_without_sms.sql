-- Fluxo sem SMS: nomes aprovados pelo organizador são reivindicados uma vez.
-- Remove os dados pessoais e estruturas do fluxo anterior com telefone/OTP.
drop index if exists public.participants_group_phone_uq;
drop function if exists public.claim_participant(uuid, text);
drop function if exists public.otp_create(uuid, text, text, int);
drop function if exists public.otp_check(uuid, text);
drop table if exists public.otp_codes;

alter table public.participants
  drop column if exists phone,
  drop column if exists verified_at,
  drop column if exists sms_status,
  drop column if exists sms_error,
  add column if not exists claimed_at timestamptz,
  add column if not exists access_token text;

update public.participants
set access_token = replace(gen_random_uuid()::text, '-', '')
where access_token is null;

alter table public.participants alter column access_token set not null;
create unique index if not exists participants_access_token_uq
  on public.participants(access_token);

create function public.claim_result(p_participant uuid, p_session_hash text, p_ttl_seconds int) returns boolean
language plpgsql security definer set search_path = public as $$
declare r participants;
begin
  select * into r from participants where id = p_participant for update;
  if not found then return false; end if;

  if not exists (select 1 from groups where id = r.group_id and drawn_at is not null) then
    return false;
  end if;
  if not exists (select 1 from assignments where giver_id = p_participant and group_id = r.group_id) then
    return false;
  end if;

  -- Repetição da mesma sessão recupera o resultado; outra sessão não consegue reivindicar o nome.
  if r.claimed_at is not null then
    return r.session_hash = p_session_hash and r.session_expires_at > now();
  end if;

  update participants
  set claimed_at = now(),
      session_hash = p_session_hash,
      session_expires_at = now() + make_interval(secs => p_ttl_seconds)
  where id = p_participant;
  return true;
exception when unique_violation then
  return false;
end $$;

revoke all on function public.claim_result(uuid, text, int) from public, anon, authenticated;
grant execute on function public.claim_result(uuid, text, int) to service_role;

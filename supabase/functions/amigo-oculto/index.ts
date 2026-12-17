import * as svc from '../_shared/service.ts';
import { createSupabaseStore } from './store.ts';

const env = (n: string) => Deno.env.get(n);
const allowedOrigin = env('ALLOWED_ORIGIN') ?? '*';

const cors = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

let deps: svc.Deps | null = null;
function getDeps(): svc.Deps {
  deps ??= {
    store: createSupabaseStore(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!),
  };
  return deps;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed', message: 'Método não permitido.' }, 405);

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.action !== 'string') throw new svc.ServiceError('invalid', 'Requisição inválida.');
    const d = getDeps();
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

    switch (body.action) {
      case 'create_group': return json(await svc.createGroup(d, body, ip));
      case 'group_info': return json(await svc.groupPublicInfo(d, body.code));
      case 'participant_link_info': {
        if (typeof body.code !== 'string' || typeof body.participantId !== 'string' || typeof body.accessToken !== 'string') {
          throw new svc.ServiceError('unauthorized', 'Link individual inválido.', 403);
        }
        const group = await d.store.getGroupByCode(body.code);
        if (!group) throw new svc.ServiceError('not_found', 'Grupo não encontrado.', 404);
        const participant = (await d.store.listParticipants(group.id)).find(
          (p) => p.id === body.participantId && p.access_token === body.accessToken,
        );
        if (!participant) throw new svc.ServiceError('unauthorized', 'Link individual inválido.', 403);
        return json({ name: participant.name, claimed: participant.claimed_at !== null });
      }
      case 'admin_get': return json(await svc.adminGet(d, body.code, body.adminToken));
      case 'admin_add_participant':
        await svc.adminAddParticipant(d, body.code, body.adminToken, body.name);
        return json({ ok: true });
      case 'admin_remove_participant':
        await svc.adminRemoveParticipant(d, body.code, body.adminToken, body.participantId);
        return json({ ok: true });
      case 'admin_reset_claim':
        await svc.adminResetClaim(d, body.code, body.adminToken, body.participantId);
        return json({ ok: true });
      case 'admin_start_draw':
        await svc.adminStartDraw(d, body.code, body.adminToken);
        return json({ ok: true });
      case 'admin_delete_group':
        await svc.adminDeleteGroup(d, body.code, body.adminToken);
        return json({ ok: true });
      case 'claim_result': return json(await svc.claimResult(d, body, ip));
      case 'get_result': return json(await svc.getResult(d, body.sessionToken));
      default: throw new svc.ServiceError('invalid', 'Ação desconhecida.');
    }
  } catch (e) {
    if (e instanceof svc.ServiceError) return json({ error: e.code, message: e.message }, e.status);
    const msg = e instanceof Error ? e.message : String(e);
    console.error('Erro interno:', msg);
    // Violações de unicidade (nome duplicado) viram erro amigável; o restante não vaza detalhes.
    if (/duplicate key|participants_group_id_name_norm_key/i.test(msg)) {
      return json({ error: 'duplicate', message: 'Já existe um participante com esse nome.' }, 409);
    }
    if (/Sorteio já realizado/.test(msg)) {
      return json({ error: 'locked', message: 'O sorteio já foi realizado: a lista não pode mais ser alterada.' }, 409);
    }
    return json({ error: 'internal', message: 'Erro interno. Tente novamente.' }, 500);
  }
});

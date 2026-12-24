import * as svc from '../supabase/functions/_shared/service';
import { sha256Hex } from '../supabase/functions/_shared/crypto';
import { LocalStore } from './localStore';

export async function getLocalParticipant(store: svc.Store, code: unknown, participantId: unknown, accessToken?: unknown) {
  if (typeof code !== 'string' || typeof participantId !== 'string') {
    throw new svc.ServiceError('not_found', 'Link individual inválido.', 404);
  }
  const group = await store.getGroupByCode(code);
  const participant = group && (await store.listParticipants(group.id)).find((p) => p.id === participantId);
  if (!participant || (accessToken && participant.access_token !== accessToken)) {
    throw new svc.ServiceError('not_found', 'Link individual inválido ou participante removido.', 404);
  }
  return { name: participant.name, claimed: participant.claimed_at !== null };
}

export async function localApi(action: string, payload: Record<string, unknown>): Promise<unknown> {
  if (!navigator.locks) {
    throw new Error('Este navegador não oferece suporte ao modo local. Use um navegador atualizado em localhost ou HTTPS.');
  }
  return navigator.locks.request('amigo-oculto-local', async () => {
    const store = new LocalStore(localStorage);
    const d: svc.Deps = { store };
    const { code, adminToken, name, participantId, sessionToken } = payload;
    switch (action) {
      case 'create_group': return svc.createGroup(d, { name, eventDate: payload.eventDate, suggestedValue: payload.suggestedValue, rules: payload.rules, participants: payload.participants }, 'local');
      case 'group_info': return svc.groupPublicInfo(d, code);
      case 'local_participant_info': return getLocalParticipant(d.store, code, participantId, payload.accessToken);
      case 'admin_get': return svc.adminGet(d, code, adminToken);
      case 'admin_recover_draw': return svc.adminRecoverDraw(d, code, adminToken);
      case 'local_recover_draw': {
        if (typeof code !== 'string' || typeof adminToken !== 'string') {
          throw new svc.ServiceError('unauthorized', 'Acesso negado.', 403);
        }
        const group = await store.getGroupByCode(code);
        if (!group || group.admin_token_hash !== (await sha256Hex(adminToken))) {
          throw new svc.ServiceError('unauthorized', 'Acesso negado.', 403);
        }
        if (!group.drawn_at) {
          throw new svc.ServiceError('not_drawn', 'O sorteio ainda não foi realizado.', 409);
        }
        const participants = await store.listParticipants(group.id);
        const namesById = new Map(participants.map((participant) => [participant.id, participant.name]));
        const pairs = (await store.getAssignments(group.id)).map((assignment) => ({
          giver: namesById.get(assignment.giver),
          receiver: namesById.get(assignment.receiver),
        })).filter((pair): pair is { giver: string; receiver: string } =>
          typeof pair.giver === 'string' && typeof pair.receiver === 'string');
        return { pairs };
      }
      case 'admin_add_participant': return svc.adminAddParticipant(d, code, adminToken, name);
      case 'admin_remove_participant': return svc.adminRemoveParticipant(d, code, adminToken, participantId);
      case 'admin_start_draw': return svc.adminStartDraw(d, code, adminToken);
      case 'admin_delete_group': return svc.adminDeleteGroup(d, code, adminToken);
      case 'claim_result': return svc.claimResult(d, { code, name, sessionToken }, 'local');
      case 'get_result': return svc.getResult(d, sessionToken);
      default: throw new svc.ServiceError('invalid', 'Ação desconhecida.');
    }
  });
}

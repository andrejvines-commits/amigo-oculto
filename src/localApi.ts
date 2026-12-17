import * as svc from '../supabase/functions/_shared/service';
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
    const d: svc.Deps = { store: new LocalStore(localStorage) };
    const { code, adminToken, name, participantId, sessionToken } = payload;
    switch (action) {
      case 'create_group': return svc.createGroup(d, { name, eventDate: payload.eventDate, suggestedValue: payload.suggestedValue, rules: payload.rules, participants: payload.participants }, 'local');
      case 'group_info': return svc.groupPublicInfo(d, code);
      case 'local_participant_info': return getLocalParticipant(d.store, code, participantId, payload.accessToken);
      case 'admin_get': return svc.adminGet(d, code, adminToken);
      case 'admin_add_participant': return svc.adminAddParticipant(d, code, adminToken, name);
      case 'admin_remove_participant': return svc.adminRemoveParticipant(d, code, adminToken, participantId);
      case 'admin_reset_claim': return svc.adminResetClaim(d, code, adminToken, participantId);
      case 'admin_start_draw': return svc.adminStartDraw(d, code, adminToken);
      case 'admin_delete_group': return svc.adminDeleteGroup(d, code, adminToken);
      case 'claim_result': return svc.claimResult(d, { code, name, sessionToken }, 'local');
      case 'get_result': return svc.getResult(d, sessionToken);
      default: throw new svc.ServiceError('invalid', 'Ação desconhecida.');
    }
  });
}

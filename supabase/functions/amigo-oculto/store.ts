import { createClient } from 'npm:@supabase/supabase-js@2';
import type { Group, Participant, Store } from '../_shared/service.ts';
import type { Pair } from '../_shared/draw.ts';

const P_COLS = 'id, group_id, name, name_norm, claimed_at, access_token';

function must<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function createSupabaseStore(url: string, serviceKey: string): Store {
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  return {
    async createGroup(g) {
      return must(await db.from('groups').insert(g).select().single()) as Group;
    },
    async getGroupByCode(code) {
      return must(await db.from('groups').select().eq('code', code).maybeSingle()) as Group | null;
    },
    async getGroupById(id) {
      return must(await db.from('groups').select().eq('id', id).maybeSingle()) as Group | null;
    },
    async deleteGroup(id) {
      must(await db.from('groups').delete().eq('id', id));
    },
    async listParticipants(groupId) {
      return must(await db.from('participants').select(P_COLS).eq('group_id', groupId).order('name')) as Participant[];
    },
    async addParticipant(groupId, name, nameNorm, accessToken) {
      return must(
        await db.from('participants').insert({
          group_id: groupId,
          name,
          name_norm: nameNorm,
          access_token: accessToken,
        }).select(P_COLS).single(),
      ) as Participant;
    },
    async removeParticipant(groupId, participantId) {
      must(await db.from('participants').delete().eq('group_id', groupId).eq('id', participantId));
    },
    async startDraw(groupId: string, pairs: Pair[]) {
      return must(await db.rpc('start_draw', { p_group: groupId, p_pairs: pairs })) as boolean;
    },
    async rateLimit(key, max, windowSec) {
      return must(await db.rpc('rate_limit_hit', { p_key: key, p_max: max, p_window_seconds: windowSec })) as boolean;
    },
    async claimResult(participantId, tokenHash, ttlSec) {
      return must(await db.rpc('claim_result', {
        p_participant: participantId,
        p_session_hash: tokenHash,
        p_ttl_seconds: ttlSec,
      })) as boolean;
    },
    async getParticipantBySession(tokenHash) {
      return must(
        await db.from('participants').select(P_COLS).eq('session_hash', tokenHash)
          .gt('session_expires_at', new Date().toISOString()).maybeSingle(),
      ) as Participant | null;
    },
    async getReceiverName(participantId) {
      const a = must(await db.from('assignments').select('receiver_id').eq('giver_id', participantId).maybeSingle()) as
        | { receiver_id: string }
        | null;
      if (!a) return null;
      const p = must(await db.from('participants').select('name').eq('id', a.receiver_id).single()) as { name: string };
      return p.name;
    },
    async getAssignments(groupId) {
      const rows = must(await db.from('assignments')
        .select('giver_id, receiver_id')
        .eq('group_id', groupId)) as { giver_id: string; receiver_id: string }[];
      return rows.map((row) => ({ giver: row.giver_id, receiver: row.receiver_id }));
    },
  };
}

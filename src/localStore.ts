import type { Group, Participant, Store } from '../supabase/functions/_shared/service';
import type { Pair } from '../supabase/functions/_shared/draw';

const STORAGE_KEY = 'amigo-oculto-local-v1';

interface LocalParticipant extends Participant {
  sessionHash?: string;
  sessionExpires?: number;
}

interface State {
  groups: Group[];
  participants: LocalParticipant[];
  assignments: Pair[];
  rates: Record<string, number[]>;
}

export class LocalStore implements Store {
  constructor(private readonly storage: Storage) {}

  async getAssignments(groupId: string): Promise<Pair[]> {
    const state = this.read();
    const participantIds = new Set(
      state.participants.filter((participant) => participant.group_id === groupId).map((participant) => participant.id),
    );
    return state.assignments.filter(
      (assignment) => participantIds.has(assignment.giver) && participantIds.has(assignment.receiver),
    );
  }

  private read(): State {
    const raw = this.storage.getItem(STORAGE_KEY);
    if (raw === null) return { groups: [], participants: [], assignments: [], rates: {} };
    const state: unknown = JSON.parse(raw);
    if (!state || typeof state !== 'object' ||
        !('groups' in state) || !Array.isArray(state.groups) ||
        !('participants' in state) || !Array.isArray(state.participants) ||
        !('assignments' in state) || !Array.isArray(state.assignments) ||
        !('rates' in state) || !state.rates || typeof state.rates !== 'object') {
      throw new Error('Os dados locais estão inválidos. Não foi possível abrir o grupo.');
    }
    return state as State;
  }

  private write(state: State) {
    this.storage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  async createGroup(input: Omit<Group, 'id' | 'drawn_at'>) {
    const state = this.read();
    const group: Group = { ...input, id: crypto.randomUUID(), drawn_at: null };
    state.groups.push(group);
    this.write(state);
    return group;
  }
  async getGroupByCode(code: string) { return this.read().groups.find((g) => g.code === code) ?? null; }
  async getGroupById(id: string) { return this.read().groups.find((g) => g.id === id) ?? null; }
  async deleteGroup(id: string) {
    const state = this.read();
    const ids = new Set(state.participants.filter((p) => p.group_id === id).map((p) => p.id));
    state.groups = state.groups.filter((g) => g.id !== id);
    state.participants = state.participants.filter((p) => p.group_id !== id);
    state.assignments = state.assignments.filter((a) => !ids.has(a.giver) && !ids.has(a.receiver));
    this.write(state);
  }
  async listParticipants(groupId: string) { return this.read().participants.filter((p) => p.group_id === groupId); }
  async addParticipant(groupId: string, name: string, nameNorm: string, accessToken = crypto.randomUUID()) {
    const state = this.read();
    const group = state.groups.find((g) => g.id === groupId);
    if (!group || group.drawn_at) throw new Error('Grupo indisponível ou sorteio já realizado.');
    if (state.participants.some((p) => p.group_id === groupId && p.name_norm === nameNorm)) throw new Error('Nome duplicado.');
    const participant: LocalParticipant = {
      id: crypto.randomUUID(),
      group_id: groupId,
      name,
      name_norm: nameNorm,
      claimed_at: null,
      access_token: accessToken,
    };
    state.participants.push(participant);
    this.write(state);
    return participant;
  }
  async removeParticipant(groupId: string, id: string) {
    const state = this.read();
    const group = state.groups.find((g) => g.id === groupId);
    if (!group || group.drawn_at) throw new Error('Grupo indisponível ou sorteio já realizado.');
    state.participants = state.participants.filter((p) => p.group_id !== groupId || p.id !== id);
    this.write(state);
  }
  async startDraw(groupId: string, pairs: Pair[]) {
    const state = this.read();
    const group = state.groups.find((g) => g.id === groupId);
    if (!group || group.drawn_at) return false;
    const ids = new Set(state.participants.filter((p) => p.group_id === groupId).map((p) => p.id));
    if (pairs.length !== ids.size || ids.size < 3 ||
        new Set(pairs.map((p) => p.giver)).size !== ids.size ||
        new Set(pairs.map((p) => p.receiver)).size !== ids.size ||
        pairs.some((p) => !ids.has(p.giver) || !ids.has(p.receiver) || p.giver === p.receiver)) {
      throw new Error('Distribuição do sorteio inválida.');
    }
    state.assignments.push(...pairs);
    group.drawn_at = new Date().toISOString();
    this.write(state);
    return true;
  }
  async rateLimit(key: string, max: number, windowSec: number) {
    const state = this.read();
    const now = Date.now();
    const hits = (state.rates[key] ?? []).filter((t) => t > now - windowSec * 1000);
    if (hits.length >= max) return false;
    state.rates[key] = [...hits, now];
    this.write(state);
    return true;
  }
  async claimResult(participantId: string, tokenHash: string, ttlSec: number) {
    const state = this.read();
    const participant = state.participants.find((p) => p.id === participantId);
    if (!participant || !state.groups.some((g) => g.id === participant.group_id && g.drawn_at) ||
        !state.assignments.some((p) => p.giver === participantId)) return false;
    if (participant.claimed_at) return participant.sessionHash === tokenHash && (participant.sessionExpires ?? 0) > Date.now();
    if (state.participants.some((p) => p.sessionHash === tokenHash)) return false;
    participant.claimed_at = new Date().toISOString();
    participant.sessionHash = tokenHash;
    participant.sessionExpires = Date.now() + ttlSec * 1000;
    this.write(state);
    return true;
  }
  async getParticipantBySession(tokenHash: string) {
    return this.read().participants.find((p) => p.sessionHash === tokenHash && (p.sessionExpires ?? 0) > Date.now()) ?? null;
  }
  async getReceiverName(participantId: string) {
    const state = this.read();
    const receiverId = state.assignments.find((p) => p.giver === participantId)?.receiver;
    return state.participants.find((p) => p.id === receiverId)?.name ?? null;
  }
}

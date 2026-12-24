import type { Pair } from '../supabase/functions/_shared/draw.ts';
import type { Group, Participant, Store } from '../supabase/functions/_shared/service.ts';

/** Implementação em memória do Store, com as mesmas regras de claim do SQL. */
export class MemoryStore implements Store {
  groups = new Map<string, Group>();
  participants = new Map<string, Participant & { sessionHash?: string; sessionExpires?: number }>();
  assignments = new Map<string, string>();
  rates = new Map<string, number[]>();
  drawCalls = 0;
  private n = 0;
  private id = () => `id-${++this.n}`;

  async createGroup(g: Omit<Group, 'id' | 'drawn_at'>) {
    const group = { ...g, id: this.id(), drawn_at: null };
    this.groups.set(group.id, group);
    return group;
  }
  async getGroupByCode(code: string) { return [...this.groups.values()].find((g) => g.code === code) ?? null; }
  async getGroupById(id: string) { return this.groups.get(id) ?? null; }
  async deleteGroup(id: string) { this.groups.delete(id); }
  async listParticipants(groupId: string) { return [...this.participants.values()].filter((p) => p.group_id === groupId); }
  async addParticipant(groupId: string, name: string, nameNorm: string, accessToken = `token-${++this.n}`) {
    if (this.groups.get(groupId)?.drawn_at) throw new Error('Sorteio já realizado');
    const p: Participant = {
      id: this.id(),
      group_id: groupId,
      name,
      name_norm: nameNorm,
      claimed_at: null,
      access_token: accessToken,
    };
    this.participants.set(p.id, p);
    return p;
  }
  async removeParticipant(groupId: string, id: string) {
    if (this.groups.get(groupId)?.drawn_at) throw new Error('Sorteio já realizado');
    this.participants.delete(id);
  }
  async startDraw(groupId: string, pairs: Pair[]) {
    this.drawCalls++;
    const g = this.groups.get(groupId)!;
    if (g.drawn_at) return false;
    for (const p of pairs) this.assignments.set(p.giver, p.receiver);
    g.drawn_at = new Date().toISOString();
    return true;
  }
  async rateLimit(key: string, max: number, windowSec: number) {
    const now = Date.now();
    const hits = (this.rates.get(key) ?? []).filter((t) => t > now - windowSec * 1000);
    if (hits.length >= max) return false;
    hits.push(now);
    this.rates.set(key, hits);
    return true;
  }
  async claimResult(pid: string, tokenHash: string, ttlSec: number) {
    const p = this.participants.get(pid)!;
    const now = Date.now();
    if (p.claimed_at) return p.sessionHash === tokenHash && (p.sessionExpires ?? 0) > now;
    if ([...this.participants.values()].some((x) => x.sessionHash === tokenHash && x.id !== pid)) return false;
    p.claimed_at = new Date(now).toISOString();
    p.sessionHash = tokenHash;
    p.sessionExpires = now + ttlSec * 1000;
    return true;
  }
  async getParticipantBySession(hash: string) {
    return [...this.participants.values()].find((p) => p.sessionHash === hash && (p.sessionExpires ?? 0) > Date.now()) ?? null;
  }
  async getReceiverName(pid: string) {
    const receiverId = this.assignments.get(pid);
    return receiverId ? this.participants.get(receiverId)!.name : null;
  }
  async getAssignments(groupId: string) {
    return [...this.participants.values()]
      .filter((participant) => participant.group_id === groupId)
      .map((participant) => ({
        giver: participant.id,
        receiver: this.assignments.get(participant.id),
      }))
      .filter((pair): pair is Pair => typeof pair.receiver === 'string');
  }
}

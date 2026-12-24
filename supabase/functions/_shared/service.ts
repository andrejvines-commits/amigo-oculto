import { drawAssignments, type Pair } from './draw.ts';
import { randomString, randomToken, sha256Hex } from './crypto.ts';

export interface Group {
  id: string;
  code: string;
  name: string;
  event_date: string | null;
  suggested_value: string | null;
  rules: string | null;
  drawn_at: string | null;
  admin_token_hash: string;
}

export interface Participant {
  id: string;
  group_id: string;
  name: string;
  name_norm: string;
  claimed_at: string | null;
  access_token?: string;
}

/** Persistência. A implementação real usa Supabase (service role); os testes usam memória. */
export interface Store {
  createGroup(g: Omit<Group, 'id' | 'drawn_at'>): Promise<Group>;
  getGroupByCode(code: string): Promise<Group | null>;
  getGroupById(id: string): Promise<Group | null>;
  deleteGroup(id: string): Promise<void>;
  listParticipants(groupId: string): Promise<Participant[]>;
  addParticipant(groupId: string, name: string, nameNorm: string, accessToken?: string): Promise<Participant>;
  removeParticipant(groupId: string, participantId: string): Promise<void>;
  /** Atômico: grava todas as atribuições e marca o grupo como sorteado. Retorna false se já sorteado. */
  startDraw(groupId: string, pairs: Pair[]): Promise<boolean>;
  /** Retorna false se o limite foi excedido. */
  rateLimit(key: string, max: number, windowSec: number): Promise<boolean>;
  /** Atômico e idempotente: marca o participante e associa a sessão uma única vez. */
  claimResult(participantId: string, tokenHash: string, ttlSec: number): Promise<boolean>;
  getParticipantBySession(tokenHash: string): Promise<Participant | null>;
  getReceiverName(participantId: string): Promise<string | null>;
  getAssignments(groupId: string): Promise<Pair[]>;
}

export interface Deps {
  store: Store;
}

export class ServiceError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export const MIN_PARTICIPANTS = 3;
export const MAX_PARTICIPANTS = 200;
export const SESSION_TTL_SEC = 7 * 24 * 3600;

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function normalizeName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function cleanText(value: unknown, max: number, required = false, label = 'Campo'): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ServiceError('invalid', `${label} é obrigatório.`);
    return null;
  }
  if (typeof value !== 'string') throw new ServiceError('invalid', `${label} inválido.`);
  const v = value.trim().replace(/\s+/g, ' ');
  if (!v && required) throw new ServiceError('invalid', `${label} é obrigatório.`);
  if (v.length > max) throw new ServiceError('invalid', `${label} deve ter no máximo ${max} caracteres.`);
  return v || null;
}

async function requireRate(d: Deps, key: string, max: number, windowSec: number) {
  if (!(await d.store.rateLimit(key, max, windowSec))) {
    throw new ServiceError('rate_limited', 'Muitas tentativas. Aguarde um pouco e tente novamente.', 429);
  }
}

// ---------- Organizador ----------

export interface CreateGroupInput {
  name: unknown;
  eventDate?: unknown;
  suggestedValue?: unknown;
  rules?: unknown;
  participants?: unknown;
}

export async function createGroup(d: Deps, input: CreateGroupInput, ip: string) {
  await requireRate(d, `create:${ip}`, 10, 3600);
  const name = cleanText(input.name, 80, true, 'Nome do grupo')!;
  if (name.length < 2) throw new ServiceError('invalid', 'Nome do grupo muito curto.');
  const eventDate = cleanText(input.eventDate, 10, false, 'Data');
  if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) throw new ServiceError('invalid', 'Data inválida.');
  const suggestedValue = cleanText(input.suggestedValue, 40, false, 'Valor sugerido');
  const rules = cleanText(input.rules, 1000, false, 'Regras');

  const rawNames = Array.isArray(input.participants) ? input.participants : [];
  if (rawNames.length > MAX_PARTICIPANTS) throw new ServiceError('invalid', `No máximo ${MAX_PARTICIPANTS} participantes.`);
  const names = rawNames.map((n) => cleanText(n, 60, true, 'Nome do participante')!);
  assertUniqueNames(names);

  const code = randomString(8, CODE_ALPHABET);
  const adminToken = randomToken();
  const participantLinks: { id: string; name: string; accessToken: string }[] = [];
  const group = await d.store.createGroup({
    code,
    name,
    event_date: eventDate,
    suggested_value: suggestedValue,
    rules,
    admin_token_hash: await sha256Hex(adminToken),
  });
  for (const n of names) {
    const accessToken = randomToken();
    const participant = await d.store.addParticipant(group.id, n, normalizeName(n), accessToken);
    participantLinks.push({ id: participant.id, name: n, accessToken });
  }
  return { code, adminToken, participantLinks };
}

function assertUniqueNames(names: string[]) {
  const seen = new Set<string>();
  for (const n of names) {
    const k = normalizeName(n);
    if (seen.has(k)) throw new ServiceError('duplicate', `O nome "${n}" está repetido. Use nomes distintos (ex.: com sobrenome).`);
    seen.add(k);
  }
}

async function requireAdmin(d: Deps, code: unknown, token: unknown): Promise<Group> {
  if (typeof code !== 'string' || typeof token !== 'string') throw new ServiceError('unauthorized', 'Acesso negado.', 403);
  const group = await d.store.getGroupByCode(code);
  if (!group || group.admin_token_hash !== (await sha256Hex(token))) {
    throw new ServiceError('unauthorized', 'Acesso negado.', 403);
  }
  return group;
}

/** Visão do organizador: nunca inclui resultados individuais. */
export async function adminGet(d: Deps, code: unknown, token: unknown) {
  const group = await requireAdmin(d, code, token);
  const participants = await d.store.listParticipants(group.id);
  return {
    group: publicGroup(group),
    participants: participants.map((p) => ({
      id: p.id,
      name: p.name,
      claimed: p.claimed_at !== null,
      accessToken: p.access_token,
    })),
    limits: { min: MIN_PARTICIPANTS, max: MAX_PARTICIPANTS },
  };
}

export async function adminAddParticipant(d: Deps, code: unknown, token: unknown, nameInput: unknown) {
  const group = await requireAdmin(d, code, token);
  if (group.drawn_at) throw new ServiceError('locked', 'O sorteio já foi realizado: a lista de participantes não pode mais ser alterada.', 409);
  const name = cleanText(nameInput, 60, true, 'Nome do participante')!;
  const list = await d.store.listParticipants(group.id);
  if (list.length >= MAX_PARTICIPANTS) throw new ServiceError('invalid', `No máximo ${MAX_PARTICIPANTS} participantes.`);
  if (list.some((p) => p.name_norm === normalizeName(name))) {
    throw new ServiceError('duplicate', 'Já existe um participante com esse nome. Use nomes distintos.');
  }
  return await d.store.addParticipant(group.id, name, normalizeName(name), randomToken());
}

export async function adminRemoveParticipant(d: Deps, code: unknown, token: unknown, participantId: unknown) {
  const group = await requireAdmin(d, code, token);
  if (group.drawn_at) throw new ServiceError('locked', 'O sorteio já foi realizado: a lista de participantes não pode mais ser alterada.', 409);
  if (typeof participantId !== 'string') throw new ServiceError('invalid', 'Participante inválido.');
  await d.store.removeParticipant(group.id, participantId);
}

export async function adminStartDraw(d: Deps, code: unknown, token: unknown) {
  const group = await requireAdmin(d, code, token);
  if (group.drawn_at) throw new ServiceError('locked', 'O sorteio já foi realizado e não pode ser refeito.', 409);
  const participants = await d.store.listParticipants(group.id);
  if (participants.length < MIN_PARTICIPANTS) {
    throw new ServiceError('too_few', `Cadastre ao menos ${MIN_PARTICIPANTS} participantes antes de sortear.`);
  }
  const pairs = drawAssignments(participants.map((p) => p.id));
  if (!(await d.store.startDraw(group.id, pairs))) {
    throw new ServiceError('locked', 'O sorteio já foi realizado e não pode ser refeito.', 409);
  }
}

export async function adminDeleteGroup(d: Deps, code: unknown, token: unknown) {
  const group = await requireAdmin(d, code, token);
  await d.store.deleteGroup(group.id);
}

export async function adminRecoverDraw(d: Deps, code: unknown, token: unknown) {
  const group = await requireAdmin(d, code, token);
  if (!group.drawn_at) throw new ServiceError('not_drawn', 'O sorteio ainda não foi realizado.', 409);
  const participants = await d.store.listParticipants(group.id);
  const namesById = new Map(participants.map((participant) => [participant.id, participant.name]));
  const assignments = await d.store.getAssignments(group.id);
  const pairs = assignments.map((assignment) => ({
    giver: namesById.get(assignment.giver),
    receiver: namesById.get(assignment.receiver),
  })).filter((pair): pair is { giver: string; receiver: string } =>
    typeof pair.giver === 'string' && typeof pair.receiver === 'string');
  return { pairs };
}

// ---------- Participante ----------

function publicGroup(g: Group) {
  return {
    code: g.code,
    name: g.name,
    eventDate: g.event_date,
    suggestedValue: g.suggested_value,
    rules: g.rules,
    drawn: g.drawn_at !== null,
  };
}

export async function groupPublicInfo(d: Deps, code: unknown) {
  if (typeof code !== 'string') throw new ServiceError('not_found', 'Grupo não encontrado.', 404);
  const group = await d.store.getGroupByCode(code);
  if (!group) throw new ServiceError('not_found', 'Grupo não encontrado.', 404);
  const participants = await d.store.listParticipants(group.id);
  return {
    ...publicGroup(group),
    participants: participants.map((p) => ({ name: p.name, claimed: p.claimed_at !== null })),
  };
}

export async function claimResult(
  d: Deps,
  input: { code: unknown; name?: unknown; participantId?: unknown; accessToken?: unknown; sessionToken: unknown },
  ip: string,
) {
  await requireRate(d, `claim:${ip}`, 30, 3600);
  if (typeof input.code !== 'string') throw new ServiceError('invalid', 'Grupo inválido.');
  if (typeof input.sessionToken !== 'string' || input.sessionToken.length < 32) {
    throw new ServiceError('invalid', 'Sessão inválida. Atualize a página e tente novamente.');
  }
  const group = await d.store.getGroupByCode(input.code);
  if (!group) throw new ServiceError('not_found', 'Grupo não encontrado.', 404);
  if (!group.drawn_at) throw new ServiceError('not_drawn', 'O organizador ainda não realizou o sorteio.', 409);
  const participants = await d.store.listParticipants(group.id);
  let participant: Participant | undefined;
  if (typeof input.participantId === 'string' && typeof input.accessToken === 'string') {
    participant = participants.find((p) => p.id === input.participantId && p.access_token === input.accessToken);
    if (!participant) throw new ServiceError('unauthorized', 'Link individual inválido.', 403);
  } else {
    const name = cleanText(input.name, 60, true, 'Nome')!;
    participant = participants.find((p) => p.name_norm === normalizeName(name));
  }
  if (!participant) throw new ServiceError('name_not_found', 'Escolha um nome cadastrado pelo organizador.', 404);

  const sessionHash = await sha256Hex(input.sessionToken);
  if (!(await d.store.claimResult(participant.id, sessionHash, SESSION_TTL_SEC))) {
    throw new ServiceError('already_claimed', 'Esse nome já foi marcado por outra sessão. Peça ajuda ao organizador.', 409);
  }
  const receiver = await d.store.getReceiverName(participant.id);
  if (!receiver) throw new ServiceError('no_result', 'Resultado indisponível.', 500);
  return { receiver, groupName: group.name };
}

async function sessionParticipant(d: Deps, token: unknown) {
  if (typeof token !== 'string' || token.length < 32) throw new ServiceError('unauthorized', 'Sessão inválida.', 401);
  const participant = await d.store.getParticipantBySession(await sha256Hex(token));
  if (!participant || !participant.claimed_at) throw new ServiceError('unauthorized', 'Sessão expirada ou inválida.', 401);
  const group = await d.store.getGroupById(participant.group_id);
  if (!group) throw new ServiceError('not_found', 'Grupo não encontrado.', 404);
  return { group, participant };
}

/** Sempre devolve o mesmo resultado salvo; nunca sorteia. */
export async function getResult(d: Deps, sessionToken: unknown) {
  const { group, participant } = await sessionParticipant(d, sessionToken);
  const receiver = await d.store.getReceiverName(participant.id);
  if (!receiver) throw new ServiceError('no_result', 'Resultado indisponível.', 500);
  return { receiver, groupName: group.name };
}

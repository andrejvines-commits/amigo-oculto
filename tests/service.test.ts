import { beforeEach, describe, expect, it } from 'vitest';
import * as svc from '../supabase/functions/_shared/service.ts';
import { MemoryStore } from './memory.ts';

const NAMES = ['Ana Souza', 'Bruno', 'Carla', 'Diego', 'Elisa'];

let store: MemoryStore;
let d: svc.Deps;
let code: string;
let token: string;

beforeEach(async () => {
  store = new MemoryStore();
  d = { store };
  const g = await svc.createGroup(d, { name: 'Família', participants: NAMES }, '1.1.1.1');
  code = g.code;
  token = g.adminToken;
});

describe('sorteio no backend', () => {
  it('só acontece uma vez e é completo, sem autoatribuição', async () => {
    await svc.adminStartDraw(d, code, token);
    expect(store.assignments.size).toBe(NAMES.length);
    for (const [giver, receiver] of store.assignments) expect(giver).not.toBe(receiver);
    expect(new Set(store.assignments.values()).size).toBe(NAMES.length);

    const before = new Map(store.assignments);
    await expect(svc.adminStartDraw(d, code, token)).rejects.toMatchObject({ code: 'locked' });
    expect(store.assignments).toEqual(before);
  });

  it('exige token do organizador e mínimo de participantes', async () => {
    await expect(svc.adminStartDraw(d, code, 'errado')).rejects.toMatchObject({ code: 'unauthorized' });
    const g = await svc.createGroup(d, { name: 'Pequeno', participants: ['A', 'B'] }, '2.2.2.2');
    await expect(svc.adminStartDraw(d, g.code, g.adminToken)).rejects.toMatchObject({ code: 'too_few' });
  });

  it('bloqueia edição de participantes depois do sorteio', async () => {
    const info = await svc.adminGet(d, code, token);
    await svc.adminStartDraw(d, code, token);
    await expect(svc.adminAddParticipant(d, code, token, 'Novo')).rejects.toMatchObject({ code: 'locked' });
    await expect(svc.adminRemoveParticipant(d, code, token, info.participants[0].id)).rejects.toMatchObject({ code: 'locked' });
  });

  it('não permite nomes repetidos nem expõe resultados ao organizador ou à lista pública', async () => {
    await expect(svc.adminAddParticipant(d, code, token, 'ana souza')).rejects.toMatchObject({ code: 'duplicate' });
    await svc.adminStartDraw(d, code, token);
    const adminView = JSON.stringify(await svc.adminGet(d, code, token));
    const publicView = JSON.stringify(await svc.groupPublicInfo(d, code));
    expect(adminView).not.toContain('receiver');
    expect(publicView).not.toContain('receiver');
    expect(publicView).toContain('"name":"Ana Souza","claimed":false');
  });
});

describe('consulta e marcação única por nome', () => {
  beforeEach(async () => { await svc.adminStartDraw(d, code, token); });

  it('aceita apenas o link secreto do participante correspondente', async () => {
    const adminView = await svc.adminGet(d, code, token);
    const ana = adminView.participants.find((p) => p.name === 'Ana Souza')!;
    await expect(svc.claimResult(d, {
      code,
      participantId: ana.id,
      accessToken: 'token-errado',
      sessionToken: 'c'.repeat(64),
    }, '8.8.8.8')).rejects.toMatchObject({ code: 'unauthorized' });

    const result = await svc.claimResult(d, {
      code,
      participantId: ana.id,
      accessToken: ana.accessToken,
      sessionToken: 'd'.repeat(64),
    }, '8.8.8.8');
    expect(result.receiver).not.toBe('Ana Souza');
  });

  it('não permite consultar antes do sorteio', async () => {
    const g = await svc.createGroup(d, { name: 'Outro', participants: NAMES }, '3.3.3.3');
    await expect(svc.claimResult(d, { code: g.code, name: 'Ana Souza', sessionToken: 'a'.repeat(64) }, '3.3.3.3'))
      .rejects.toMatchObject({ code: 'not_drawn' });
  });

  it('mostra o resultado correto e marca o nome como consultado', async () => {
    const r = await svc.claimResult(d, { code, name: 'ana  SOUZA', sessionToken: 'a'.repeat(64) }, '9.9.9.9');
    const ana = [...store.participants.values()].find((p) => p.name === 'Ana Souza')!;
    expect(r.receiver).toBe(store.participants.get(store.assignments.get(ana.id)!)!.name);
    expect(r.receiver).not.toBe('Ana Souza');
    expect((await svc.groupPublicInfo(d, code)).participants?.find((p) => p.name === 'Ana Souza')?.claimed).toBe(true);
    expect((await svc.adminGet(d, code, token)).participants.find((p) => p.name === 'Ana Souza')?.claimed).toBe(true);
  });

  it('o organizador pode colocar apenas um participante como não consultado', async () => {
    await svc.claimResult(d, { code, name: 'Ana Souza', sessionToken: 'a'.repeat(64) }, '9.9.9.9');
    await svc.claimResult(d, { code, name: 'Bruno', sessionToken: 'b'.repeat(64) }, '9.9.9.9');
    const ana = (await svc.adminGet(d, code, token)).participants.find((p) => p.name === 'Ana Souza')!;

    await svc.adminResetClaim(d, code, token, ana.id);

    expect((await svc.adminGet(d, code, token)).participants.find((p) => p.name === 'Ana Souza')?.claimed).toBe(false);
    expect((await svc.adminGet(d, code, token)).participants.find((p) => p.name === 'Bruno')?.claimed).toBe(true);
  });

  it('rejeita nome que não está na lista', async () => {
    await expect(svc.claimResult(d, { code, name: 'Fulano', sessionToken: 'a'.repeat(64) }, '9.9.9.9'))
      .rejects.toMatchObject({ code: 'name_not_found' });
  });

  it('um nome marcado não pode ser consultado por outra sessão', async () => {
    const first = await svc.claimResult(d, { code, name: 'Ana Souza', sessionToken: 'a'.repeat(64) }, '9.9.9.9');
    await expect(svc.claimResult(d, { code, name: 'Ana Souza', sessionToken: 'b'.repeat(64) }, '8.8.8.8'))
      .rejects.toMatchObject({ code: 'already_claimed' });
    expect((await svc.getResult(d, 'a'.repeat(64))).receiver).toBe(first.receiver);
  });

  it('repetir a solicitação com a mesma sessão devolve o mesmo resultado sem sortear de novo', async () => {
    const first = await svc.claimResult(d, { code, name: 'Carla', sessionToken: 'c'.repeat(64) }, '9.9.9.9');
    const again = await svc.claimResult(d, { code, name: 'Carla', sessionToken: 'c'.repeat(64) }, '9.9.9.9');
    expect(again.receiver).toBe(first.receiver);
    expect((await svc.getResult(d, 'c'.repeat(64))).receiver).toBe(first.receiver);
    expect(store.drawCalls).toBe(1);
  });

  it('protege consultas concorrentes: só a primeira sessão reivindica o nome', async () => {
    const results = await Promise.allSettled([
      svc.claimResult(d, { code, name: 'Diego', sessionToken: 'd'.repeat(64) }, '9.9.9.9'),
      svc.claimResult(d, { code, name: 'Diego', sessionToken: 'e'.repeat(64) }, '9.9.9.9'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });

  it('todos os participantes recebem resultados distintos', async () => {
    const receivers: string[] = [];
    for (let i = 0; i < NAMES.length; i++) {
      receivers.push((await svc.claimResult(d, {
        code,
        name: NAMES[i],
        sessionToken: `${i}`.repeat(64),
      }, `7.7.7.${i}`)).receiver);
    }
    expect(new Set(receivers).size).toBe(NAMES.length);
  });

  it('limita tentativas por IP', async () => {
    for (let i = 0; i < 30; i++) {
      await svc.claimResult(d, { code, name: NAMES[i % NAMES.length], sessionToken: `${i}`.repeat(64) }, '6.6.6.6')
        .catch(() => undefined);
    }
    await expect(svc.claimResult(d, { code, name: 'Elisa', sessionToken: 'z'.repeat(64) }, '6.6.6.6'))
      .rejects.toMatchObject({ code: 'rate_limited' });
  });
});

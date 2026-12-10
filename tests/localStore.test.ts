import { describe, expect, it } from 'vitest';
import { LocalStore } from '../src/localStore';
import { getLocalParticipant } from '../src/localApi';
import * as service from '../supabase/functions/_shared/service';

class TestStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe('modelo local', () => {
  it('preserva o sorteio e o resultado entre novas instâncias do armazenamento', async () => {
    const storage = new TestStorage();
    const first = { store: new LocalStore(storage) };
    const group = await service.createGroup(first, { name: 'Teste', participants: ['Ana', 'Bruno', 'Carla'] }, 'local');
    await service.adminStartDraw(first, group.code, group.adminToken);
    const token = 'a'.repeat(64);
    const result = await service.claimResult(first, { code: group.code, name: 'Ana', sessionToken: token }, 'local');

    const reopened = { store: new LocalStore(storage) };
    expect(await service.getResult(reopened, token)).toEqual(result);
    expect((await service.groupPublicInfo(reopened, group.code)).participants.find((p) => p.name === 'Ana')?.claimed).toBe(true);
    await expect(service.adminStartDraw(reopened, group.code, group.adminToken)).rejects.toMatchObject({ code: 'locked' });
    await expect(service.claimResult(reopened, { code: group.code, name: 'Ana', sessionToken: 'b'.repeat(64) }, 'local'))
      .rejects.toMatchObject({ code: 'already_claimed' });
    await service.adminDeleteGroup(reopened, group.code, group.adminToken);
    await expect(service.groupPublicInfo(first, group.code)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('não substitui dados locais corrompidos por um grupo vazio', async () => {
    const storage = new TestStorage();
    storage.setItem('amigo-oculto-local-v1', '{"groups":[]}');
    await expect(new LocalStore(storage).getGroupByCode('abc')).rejects.toThrow('dados locais estão inválidos');
    expect(storage.getItem('amigo-oculto-local-v1')).toBe('{"groups":[]}');
  });

  it('associa cada link individual somente ao participante do grupo e recupera o mesmo resultado', async () => {
    const store = new LocalStore(new TestStorage());
    const deps = { store };
    const group = await service.createGroup(deps, { name: 'Festa', participants: ['Ana', 'Bruno', 'Carla'] }, 'local');
    const otherGroup = await service.createGroup(deps, { name: 'Outro', participants: ['Ana', 'Bruno', 'Carla'] }, 'local');
    const participants = (await service.adminGet(deps, group.code, group.adminToken)).participants;
    const ana = participants.find((p) => p.name === 'Ana')!;
    const bruno = participants.find((p) => p.name === 'Bruno')!;

    expect(await getLocalParticipant(store, group.code, ana.id)).toEqual({ name: 'Ana', claimed: false });
    await expect(getLocalParticipant(store, otherGroup.code, ana.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(getLocalParticipant(store, group.code, 'inexistente')).rejects.toMatchObject({ code: 'not_found' });
    await service.adminStartDraw(deps, group.code, group.adminToken);
    const first = await service.claimResult(deps, { code: group.code, name: 'Ana', sessionToken: ana.id }, 'local');
    expect(first.receiver).not.toBe('Ana');
    expect(await getLocalParticipant(store, group.code, ana.id)).toEqual({ name: 'Ana', claimed: true });
    expect(await service.getResult(deps, ana.id)).toEqual(first);
    expect(await service.claimResult(deps, { code: group.code, name: 'Ana', sessionToken: ana.id }, 'local')).toEqual(first);
    await expect(service.getResult(deps, bruno.id)).rejects.toMatchObject({ code: 'unauthorized' });
    const second = await service.claimResult(deps, { code: group.code, name: 'Bruno', sessionToken: bruno.id }, 'local');
    expect(second.receiver).not.toBe(first.receiver);
  });
});

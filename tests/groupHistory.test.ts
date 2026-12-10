import { beforeEach, describe, expect, it } from 'vitest';
import { forgetGroup, getSavedGroups, saveGroup } from '../src/groupHistory';

class TestStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

describe('histórico de grupos no navegador', () => {
  beforeEach(() => {
    const storage = new TestStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  });

  it('salva, atualiza e remove grupos sem duplicar códigos', () => {
    saveGroup({ code: 'grupo1', adminToken: 'token1', name: 'Natal' });
    saveGroup({ code: 'grupo1', adminToken: 'token1', name: 'Natal atualizado' });
    saveGroup({ code: 'grupo2', adminToken: 'token2', name: 'Família' });

    expect(getSavedGroups()).toHaveLength(2);
    expect(getSavedGroups().find((g) => g.code === 'grupo1')?.name).toBe('Natal atualizado');

    forgetGroup('grupo1');
    expect(getSavedGroups().map((g) => g.code)).toEqual(['grupo2']);
  });
});

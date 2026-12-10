import { describe, expect, it } from 'vitest';
import { drawAssignments } from '../supabase/functions/_shared/draw.ts';

describe('sorteio', () => {
  it('gera distribuição completa, sem autoatribuição e sem repetição de sorteados', () => {
    for (let n = 2; n <= 40; n++) {
      for (let run = 0; run < 50; run++) {
        const ids = Array.from({ length: n }, (_, i) => `p${i}`);
        const pairs = drawAssignments(ids);
        expect(pairs.map((p) => p.giver)).toEqual(ids);
        expect(pairs.every((p) => p.giver !== p.receiver)).toBe(true);
        expect(new Set(pairs.map((p) => p.receiver))).toEqual(new Set(ids));
      }
    }
  });

  it('rejeita listas inválidas', () => {
    expect(() => drawAssignments(['a'])).toThrow();
    expect(() => drawAssignments(['a', 'a', 'b'])).toThrow();
  });

  it('produz resultados variados', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const seen = new Set(Array.from({ length: 200 }, () => JSON.stringify(drawAssignments(ids))));
    expect(seen.size).toBeGreaterThan(10);
  });
});

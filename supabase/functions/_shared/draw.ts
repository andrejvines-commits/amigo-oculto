import { randomInt } from './crypto.ts';

export interface Pair {
  giver: string;
  receiver: string;
}

/**
 * Sorteia um desarranjo uniforme: ninguém tira a si mesmo e cada pessoa
 * é sorteada exatamente uma vez (a distribuição é uma permutação sem ponto fixo).
 * Usa embaralhamento Fisher-Yates com rejeição de pontos fixos.
 */
export function drawAssignments(ids: string[], rand: (max: number) => number = randomInt): Pair[] {
  if (ids.length < 2) throw new Error('São necessários ao menos 2 participantes.');
  if (new Set(ids).size !== ids.length) throw new Error('Participantes duplicados.');

  for (let attempt = 0; attempt < 10_000; attempt++) {
    const shuffled = [...ids];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (shuffled.every((receiver, i) => receiver !== ids[i])) {
      return ids.map((giver, i) => ({ giver, receiver: shuffled[i] }));
    }
  }
  throw new Error('Não foi possível gerar o sorteio.');
}

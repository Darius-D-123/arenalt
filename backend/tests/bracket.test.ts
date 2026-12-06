import { describe, expect, it } from 'vitest';
import { buildBracket, isValidSeriesScore, nextPowerOfTwo, placementForLoss, roundLabel, seedOrder } from '../src/lib/bracket';

describe('tinklelio logika', () => {
  it('apvalina iki artimiausio 2 laipsnio', () => {
    expect(nextPowerOfTwo(2)).toBe(2);
    expect(nextPowerOfTwo(5)).toBe(8);
    expect(nextPowerOfTwo(12)).toBe(16);
  });

  it('standartinė seeding tvarka – stipriausi susitinka vėliausiai', () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it('5 komandoms sukuria 7 mačus ir 3 „bye“ stipriausioms komandoms', () => {
    const slots = buildBracket(['A', 'B', 'C', 'D', 'E']);
    expect(slots).toHaveLength(7);
    const first = slots.filter((s) => s.round === 1);
    const byes = first.filter((s) => s.teamB === null);
    expect(byes.map((s) => s.teamA).sort()).toEqual(['A', 'B', 'C']);
    // Kiekviename pirmo raundo mače yra bent viena komanda
    expect(first.every((s) => s.teamA !== null)).toBe(true);
    // Finalas neturi kito mačo, o visi kiti rodo į kitą raundą
    expect(slots.filter((s) => s.next === null)).toHaveLength(1);
    expect(slots.find((s) => s.round === 3)?.label).toBe('Finalas');
  });

  it('laimėtojas pereina į teisingą kito mačo pusę', () => {
    const slots = buildBracket(['A', 'B', 'C', 'D']);
    const [m0, m1] = slots.filter((s) => s.round === 1);
    expect(m0.next).toEqual({ round: 2, position: 0, slot: 'A' });
    expect(m1.next).toEqual({ round: 2, position: 0, slot: 'B' });
  });

  it('meta klaidą, kai komandų mažiau nei 2', () => {
    expect(() => buildBracket(['A'])).toThrow();
  });

  it('raundų pavadinimai lietuviškai', () => {
    expect(roundLabel(4, 4)).toBe('Finalas');
    expect(roundLabel(3, 4)).toBe('Pusfinalis');
    expect(roundLabel(2, 4)).toBe('Ketvirtfinalis');
    expect(roundLabel(1, 4)).toBe('1 raundas');
  });

  it('tikrina „best of“ serijos rezultatą', () => {
    expect(isValidSeriesScore(1, 1, 0)).toBe(true);
    expect(isValidSeriesScore(1, 2, 0)).toBe(false);
    expect(isValidSeriesScore(3, 2, 1)).toBe(true);
    expect(isValidSeriesScore(3, 2, 2)).toBe(false);
    expect(isValidSeriesScore(3, 1, 1)).toBe(false);
    expect(isValidSeriesScore(5, 1, 3)).toBe(true);
    expect(isValidSeriesScore(5, -1, 3)).toBe(false);
  });

  it('galutinė vieta pagal pralaimėjimo raundą', () => {
    expect(placementForLoss(3, 3)).toBe(2); // finalas
    expect(placementForLoss(2, 3)).toBe(3); // pusfinalis
    expect(placementForLoss(1, 3)).toBe(5); // ketvirtfinalis
  });
});

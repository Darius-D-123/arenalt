/**
 * Vienos eliminacijos tinklelio logika (grynosios funkcijos, lengvai testuojamos).
 */

export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Standartinė „seeding“ tvarka: 1 žaidžia su paskutiniu, 2 su priešpaskutiniu ir t. t.,
 * o stipriausios komandos susitinka kuo vėliau.
 * size=8 → [1, 8, 4, 5, 2, 7, 3, 6]
 */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const next = order.length * 2 + 1;
    order = order.flatMap((s) => [s, next - s]);
  }
  return order.slice(0, size);
}

export function roundLabel(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Finalas';
  if (fromEnd === 1) return 'Pusfinalis';
  if (fromEnd === 2) return 'Ketvirtfinalis';
  return `${round} raundas`;
}

export interface BracketSlot<T> {
  round: number;
  position: number;
  label: string;
  teamA: T | null;
  teamB: T | null;
  /** Kitos rungtynės: į kurią poziciją ir kurią pusę pereina laimėtojas */
  next: { round: number; position: number; slot: 'A' | 'B' } | null;
}

/**
 * Sukuria visų raundų mačų struktūrą. Komandos pateikiamos jau surikiuotos pagal reitingą
 * (pirmoji – stipriausia). Jei komandų mažiau nei 2^n, stipriausios gauna „bye“ (teamB = null).
 */
export function buildBracket<T>(seededTeams: T[]): BracketSlot<T>[] {
  if (seededTeams.length < 2) throw new Error('Tinkleliui reikia bent 2 komandų');
  const size = nextPowerOfTwo(seededTeams.length);
  const totalRounds = Math.log2(size);
  const order = seedOrder(size);
  const slots: BracketSlot<T>[] = [];

  for (let round = 1; round <= totalRounds; round++) {
    const matchesInRound = size / 2 ** round;
    for (let position = 0; position < matchesInRound; position++) {
      const next =
        round < totalRounds
          ? { round: round + 1, position: Math.floor(position / 2), slot: (position % 2 === 0 ? 'A' : 'B') as 'A' | 'B' }
          : null;
      let teamA: T | null = null;
      let teamB: T | null = null;
      if (round === 1) {
        const seedA = order[position * 2];
        const seedB = order[position * 2 + 1];
        teamA = seededTeams[seedA - 1] ?? null;
        teamB = seededTeams[seedB - 1] ?? null;
      }
      slots.push({ round, position, label: roundLabel(round, totalRounds), teamA, teamB, next });
    }
  }
  return slots;
}

/** Ar rezultatas galimas „best of N“ serijoje (pvz. Bo3: 2:0, 2:1, 0:2, 1:2) */
export function isValidSeriesScore(bestOf: number, scoreA: number, scoreB: number): boolean {
  const toWin = Math.ceil(bestOf / 2);
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) return false;
  const hi = Math.max(scoreA, scoreB);
  const lo = Math.min(scoreA, scoreB);
  return hi === toWin && lo < toWin;
}

/**
 * Galutinė vieta pagal raundą, kuriame komanda pralaimėjo:
 * finale – 2 vieta, pusfinalyje – 3, ketvirtfinalyje – 5, aštuntfinalyje – 9 ir t. t.
 */
export function placementForLoss(round: number, totalRounds: number): number {
  return 2 ** (totalRounds - round) + 1;
}

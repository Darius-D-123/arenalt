import { describe, expect, it } from 'vitest';
import { ageGroup } from '../src/services/analytics.service';
import { slugify } from '../src/models/common';

describe('pagalbinės funkcijos', () => {
  const at = new Date('2026-06-01');
  it('amžiaus grupės', () => {
    expect(ageGroup(2012, at)).toBe('13–17');
    expect(ageGroup(2004, at)).toBe('18–24');
    expect(ageGroup(1995, at)).toBe('25–34');
    expect(ageGroup(1985, at)).toBe('35–44');
    expect(ageGroup(1970, at)).toBe('45+');
    expect(ageGroup(undefined, at)).toBe('nežinoma');
  });

  it('slug su lietuviškomis raidėmis', () => {
    expect(slugify('Žalgirio taurė 2026')).toBe('zalgirio-taure-2026');
    expect(slugify('  Kauno LAN!! ')).toBe('kauno-lan');
  });
});

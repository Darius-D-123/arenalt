import type { SchemaOptions } from 'mongoose';

/** Bendri schemų nustatymai: createdAt/updatedAt laukai ir be __v lauko */
export const baseOptions: SchemaOptions = {
  timestamps: true,
  versionKey: false,
  toJSON: { virtuals: true, versionKey: false },
  toObject: { virtuals: true, versionKey: false },
  id: false,
};

export const REGIONS = ['LT', 'LV', 'EE', 'PL', 'EU', 'NA', 'ASIA'] as const;
export type Region = (typeof REGIONS)[number];

/** Paverčia tekstą į URL draugišką slug (su lietuviškų raidžių transliteracija) */
export function slugify(text: string): string {
  const map: Record<string, string> = {
    ą: 'a', č: 'c', ę: 'e', ė: 'e', į: 'i', š: 's', ų: 'u', ū: 'u', ž: 'z',
  };
  return text
    .toLowerCase()
    .replace(/[ąčęėįšųūž]/g, (ch) => map[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Slug su atsitiktine galūne, kad būtų unikalus */
export function uniqueSlug(text: string): string {
  return `${slugify(text) || 'item'}-${Math.random().toString(36).slice(2, 7)}`;
}

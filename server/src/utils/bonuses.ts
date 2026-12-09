import { isPlainObject, text } from "./validate.js";

export interface StatBonus {
  statKey: string;
  value: number;
}

/** Bonus d'objet : stat ciblée + valeur entière, 20 entrées maximum. */
export function normalizeBonuses(value: unknown): StatBonus[] | null {
  if (!Array.isArray(value) || value.length > 20) return null;
  const bonuses: StatBonus[] = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) return null;
    const statKey = text(raw.statKey, 60);
    const amount = Number(raw.value);
    if (!statKey || !Number.isFinite(amount)) return null;
    bonuses.push({
      statKey,
      value: Math.max(-999, Math.min(999, Math.trunc(amount))),
    });
  }
  return bonuses;
}

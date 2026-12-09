import { randomInt } from "node:crypto";

export interface DiceResult {
  rolls: number[];
  kept: number[];
  modifier: number;
  total: number;
}

/**
 * Parse et exécute une expression de dé simple : NdF(+/-M), avec option kh1 / kl1.
 * Ex: "1d20", "2d6+3", "2d20kh1", "d100".
 */
export function rollDiceExpression(expr: string): DiceResult | null {
  const clean = expr.trim().toLowerCase().replace(/\s+/g, "");
  const match = clean.match(/^(\d*)d(\d+)(kh1|kl1)?([+-]\d+)?$/);
  if (!match) return null;

  const count = Math.min(100, Math.max(1, match[1] ? Number(match[1]) : 1));
  const sides = Math.min(10000, Math.max(2, Number(match[2])));
  const keepMode = match[3] as "kh1" | "kl1" | undefined;
  const modifier = match[4] ? Number(match[4]) : 0;

  const rolls: number[] = [];
  for (let i = 0; i < count; i++) {
    rolls.push(randomInt(1, sides + 1));
  }

  let kept = rolls;
  if (keepMode === "kh1") kept = [Math.max(...rolls)];
  if (keepMode === "kl1") kept = [Math.min(...rolls)];

  const total = kept.reduce((acc, n) => acc + n, 0) + modifier;
  return { rolls, kept, modifier, total };
}

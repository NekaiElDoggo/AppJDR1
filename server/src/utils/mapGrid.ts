export const MAX_GRID = 64;
export const DEFAULT_COLS = 12;
export const DEFAULT_ROWS = 8;

const CELL_KEY_RE = /^(\d{1,2})-(\d{1,2})$/;

/** Taille de grille bornée entre 1 et 64 ; une valeur non numérique garde l'ancienne taille. */
export function clampGridSize(value: unknown, fallback: number): number {
  const size = Number(value);
  if (!Number.isFinite(size)) return fallback;
  return Math.min(MAX_GRID, Math.max(1, Math.trunc(size)));
}

export function isCellInBounds(key: string, cols: number, rows: number): boolean {
  const match = CELL_KEY_RE.exec(key);
  if (!match) return false;
  const row = Number(match[1]);
  const col = Number(match[2]);
  return row < rows && col < cols;
}

/** Les clés hors grille sont ignorées : réduire la grille ne casse pas la carte. */
export function normalizeFog(value: unknown, cols: number, rows: number): string[] | null {
  if (!Array.isArray(value)) return null;
  const cells = new Set<string>();
  for (const key of value) {
    if (typeof key === "string" && isCellInBounds(key, cols, rows)) cells.add(key);
  }
  return [...cells];
}

/** Cases peintes : objet { "ligne-colonne": "preset" }, valeurs courtes uniquement. */
export function normalizeTiles(value: unknown, cols: number, rows: number): Record<string, string> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const tiles: Record<string, string> = {};
  let count = 0;
  for (const [key, tile] of Object.entries(value as Record<string, unknown>)) {
    if (!isCellInBounds(key, cols, rows)) continue;
    if (typeof tile !== "string" || !tile || tile.length > 32) continue;
    tiles[key] = tile;
    count += 1;
    if (count >= cols * rows) break;
  }
  return tiles;
}

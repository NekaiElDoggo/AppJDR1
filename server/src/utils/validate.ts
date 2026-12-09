import { Prisma } from "@prisma/client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[\p{L}\p{N}_-]{2,32}$/u;

export const ENTITY_TYPES = ["CHARACTER", "NPC", "MONSTER", "ITEM", "LOCATION"] as const;
export type EntityTypeName = (typeof ENTITY_TYPES)[number];

export function isEntityType(value: unknown): value is EntityTypeName {
  return typeof value === "string" && (ENTITY_TYPES as readonly string[]).includes(value);
}

export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

export function isUsername(value: string): boolean {
  return USERNAME_RE.test(value);
}

/** Chaîne non vide et bornée, sans espaces autour. */
export function text(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringArray(value: unknown, max = 200): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  if (!value.every((v) => typeof v === "string")) return null;
  return value as string[];
}

export function isPrismaCode(err: unknown, code: string): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

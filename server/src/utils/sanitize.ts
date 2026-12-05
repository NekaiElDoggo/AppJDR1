import type { CampaignRole } from "@prisma/client";

export interface SanitizableEntity {
  id: string;
  ownerId: string | null;
  hiddenToPlayers: boolean;
  hiddenFields: unknown;
  data: unknown;
  statuses?: Array<{ id: string; hiddenToPlayers: boolean; [key: string]: unknown }>;
  [key: string]: unknown;
}

/**
 * Filtre strictement les entités, champs et statuts cachés aux joueurs côté serveur.
 */
export function sanitizeEntityForRole<T extends SanitizableEntity>(
  entity: T,
  role: CampaignRole,
  userId: string
): T | null {
  if (role === "GM") return entity;

  if (entity.hiddenToPlayers && entity.ownerId !== userId) {
    return null;
  }

  const hiddenKeys = Array.isArray(entity.hiddenFields)
    ? new Set(entity.hiddenFields.map(String))
    : new Set<string>();

  const rawData =
    entity.data && typeof entity.data === "object" && !Array.isArray(entity.data)
      ? (entity.data as Record<string, unknown>)
      : {};

  const filteredData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawData)) {
    if (!hiddenKeys.has(k)) {
      filteredData[k] = v;
    }
  }

  const filteredStatuses = Array.isArray(entity.statuses)
    ? entity.statuses.filter((s) => !s.hiddenToPlayers)
    : undefined;

  return {
    ...entity,
    data: filteredData,
    ...(filteredStatuses !== undefined ? { statuses: filteredStatuses } : {}),
  };
}

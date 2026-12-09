import { Router } from "express";
import type { Request } from "express";
import type { EntityType, Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignMember } from "../middleware/campaign.js";
import { emitTo } from "../socket.js";
import { ah } from "../utils/http.js";
import { normalizeBonuses, type StatBonus } from "../utils/bonuses.js";
import { sanitizeEntityForRole } from "../utils/sanitize.js";
import { isEntityType, isPlainObject, stringArray, text } from "../utils/validate.js";

export const entitiesRouter = Router({ mergeParams: true });
entitiesRouter.use(requireAuth, requireCampaignMember);

const entityInclude = {
  statuses: true,
  inventoryOwned: {
    include: {
      itemEntity: {
        select: { id: true, name: true, imageUrl: true, hiddenToPlayers: true, bonuses: true },
      },
    },
  },
} as const;

function campaignIdOf(req: Request) {
  return String(req.params.id);
}

async function findEntityInCampaign(campaignId: string, entityId: string) {
  const entity = await prisma.entity.findUnique({ where: { id: entityId } });
  return entity && entity.campaignId === campaignId ? entity : null;
}

async function findInventoryInCampaign(campaignId: string, invId: string) {
  const item = await prisma.inventoryItem.findUnique({
    where: { id: invId },
    include: { ownerEntity: true },
  });
  return item && item.ownerEntity.campaignId === campaignId ? item : null;
}

function canManage(campaignRole: string | undefined, ownerId: string | null, userId: string) {
  return campaignRole === "GM" || (ownerId !== null && ownerId === userId);
}

function notify(campaignId: string, entityId?: string) {
  emitTo(`campaign:${campaignId}`, "entities_changed", { entityId });
}

/** Somme des bonus des objets équipés, par clé de stat. */
function computeStatBonuses(
  inventoryOwned:
    | Array<{ equipped: boolean; itemEntity: { hiddenToPlayers?: boolean; bonuses?: unknown } | null }>
    | undefined,
  includeHidden: boolean
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const inv of inventoryOwned ?? []) {
    if (!inv.equipped || !inv.itemEntity) continue;
    if (!includeHidden && inv.itemEntity.hiddenToPlayers) continue;
    const bonuses = Array.isArray(inv.itemEntity.bonuses)
      ? (inv.itemEntity.bonuses as StatBonus[])
      : [];
    for (const bonus of bonuses) {
      if (typeof bonus?.statKey !== "string" || !Number.isFinite(bonus?.value)) continue;
      totals[bonus.statKey] = (totals[bonus.statKey] ?? 0) + bonus.value;
    }
  }
  return totals;
}

entitiesRouter.get(
  "/",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entities = await prisma.entity.findMany({
      where: { campaignId },
      include: entityInclude,
      orderBy: { createdAt: "asc" },
    });

    const safe = entities
      .map((entity) => ({
        ...entity,
        statBonuses: computeStatBonuses(entity.inventoryOwned, req.campaignRole === "GM"),
      }))
      .filter((e) => req.campaignRole === "GM" || e.approved || e.ownerId === req.user!.userId)
      .map((e) => sanitizeEntityForRole(e, req.campaignRole!, req.user!.userId))
      .filter((e): e is NonNullable<typeof e> => e !== null);

    res.json({ entities: safe });
  })
);

entitiesRouter.post(
  "/",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const isGm = req.campaignRole === "GM";
    const type = req.body?.type;
    const name = text(req.body?.name, 100);

    if (!isEntityType(type) || !name) {
      res.status(400).json({ error: "Type et nom valides requis" });
      return;
    }
    if (isGm && type === "CHARACTER") {
      res.status(403).json({ error: "Le MJ ne peut pas créer de fiche joueur" });
      return;
    }
    if (!isGm && type !== "CHARACTER") {
      res.status(403).json({ error: "Seul le MJ peut créer ce type d'entité" });
      return;
    }
    if (!isGm) {
      const owned = await prisma.entity.findFirst({
        where: { campaignId, ownerId: req.user!.userId, type: "CHARACTER" },
        select: { id: true },
      });
      if (owned) {
        res.status(409).json({ error: "Vous avez déjà une fiche dans cette partie" });
        return;
      }
    }

    const templateId = req.body?.templateId == null ? null : String(req.body.templateId);
    let template = null;
    if (templateId) {
      template = await prisma.sheetTemplate.findFirst({ where: { id: templateId, campaignId } });
      if (!template) {
        res.status(400).json({ error: "Modèle de fiche introuvable" });
        return;
      }
      if (template.entityType !== type) {
        res.status(400).json({ error: "Le modèle ne correspond pas au type de fiche" });
        return;
      }
    }

    // Les champs "Caché MJ" du modèle s'appliquent aussi aux fiches créées par un joueur.
    const templateFields = Array.isArray(template?.fields) ? (template.fields as Array<Record<string, unknown>>) : [];
    const defaultHiddenFields = templateFields
      .filter((f) => f?.defaultHidden === true && typeof f.key === "string")
      .map((f) => f.key as string);

    let hiddenFields = defaultHiddenFields;
    if (isGm && req.body?.hiddenFields !== undefined) {
      const parsed = stringArray(req.body.hiddenFields);
      if (!parsed) {
        res.status(400).json({ error: "Champs cachés invalides" });
        return;
      }
      hiddenFields = parsed;
    }

    const data = req.body?.data === undefined ? {} : req.body.data;
    if (!isPlainObject(data)) {
      res.status(400).json({ error: "Données de fiche invalides" });
      return;
    }

    let bonuses: StatBonus[] = [];
    if (req.body?.bonuses !== undefined) {
      const parsed = normalizeBonuses(req.body.bonuses);
      if (!parsed) {
        res.status(400).json({ error: "Bonus d'objet invalides" });
        return;
      }
      bonuses = parsed;
    }

    const imageUrl = req.body?.imageUrl == null ? null : text(req.body.imageUrl, 2048);

    // Verrou par campagne : évite deux fiches du même nom créées en parallèle.
    const entity = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${campaignId}))`;
      const duplicate = await tx.entity.findFirst({
        where: { campaignId, name: { equals: name, mode: "insensitive" } },
      });
      if (duplicate) return null;

      return tx.entity.create({
        data: {
          campaignId,
          templateId,
          ownerId: isGm ? null : req.user!.userId,
          type: type as EntityType,
          name,
          imageUrl,
          data: data as Prisma.InputJsonValue,
          hiddenFields,
          hiddenToPlayers: isGm ? Boolean(req.body?.hiddenToPlayers) : false,
          approved: isGm,
          bonuses: bonuses as unknown as Prisma.InputJsonValue,
        },
        include: entityInclude,
      });
    });

    if (!entity) {
      res.status(409).json({ error: "Une fiche avec ce nom existe déjà dans la partie" });
      return;
    }

    res.status(201).json({
      entity: sanitizeEntityForRole(entity, req.campaignRole!, req.user!.userId),
      pendingApproval: !isGm,
    });
    notify(campaignId, entity.id);
  })
);

entitiesRouter.patch(
  "/:entityId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entityId = String(req.params.entityId);
    const existing = await findEntityInCampaign(campaignId, entityId);
    if (!existing) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }

    const isGm = req.campaignRole === "GM";
    if (!canManage(req.campaignRole, existing.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Modification non autorisée" });
      return;
    }
    if (!isGm && existing.approved) {
      res.status(403).json({ error: "Une fiche validée ne peut être modifiée que par le MJ" });
      return;
    }

    const updateData: Record<string, unknown> = {};
    if (req.body?.name !== undefined) {
      const name = text(req.body.name, 100);
      if (!name) {
        res.status(400).json({ error: "Nom invalide" });
        return;
      }
      updateData.name = name;
    }
    if (req.body?.imageUrl !== undefined) {
      if (req.body.imageUrl === null || req.body.imageUrl === "") {
        updateData.imageUrl = null;
      } else {
        const imageUrl = text(req.body.imageUrl, 2048);
        if (!imageUrl) {
          res.status(400).json({ error: "URL d'image invalide" });
          return;
        }
        updateData.imageUrl = imageUrl;
      }
    }
    if (req.body?.data !== undefined) {
      if (!isPlainObject(req.body.data)) {
        res.status(400).json({ error: "Données de fiche invalides" });
        return;
      }
      updateData.data = req.body.data;
    }
    if (isGm && req.body?.hiddenFields !== undefined) {
      const hiddenFields = stringArray(req.body.hiddenFields);
      if (!hiddenFields) {
        res.status(400).json({ error: "Champs cachés invalides" });
        return;
      }
      updateData.hiddenFields = hiddenFields;
    }
    if (isGm && req.body?.hiddenToPlayers !== undefined) {
      updateData.hiddenToPlayers = Boolean(req.body.hiddenToPlayers);
    }
    if (req.body?.bonuses !== undefined) {
      const parsed = normalizeBonuses(req.body.bonuses);
      if (!parsed) {
        res.status(400).json({ error: "Bonus d'objet invalides" });
        return;
      }
      updateData.bonuses = parsed;
    }

    const updated = await prisma.entity.update({
      where: { id: entityId },
      data: updateData,
      include: entityInclude,
    });

    notify(campaignId, updated.id);
    res.json({ entity: sanitizeEntityForRole(updated, req.campaignRole!, req.user!.userId) });
  })
);

entitiesRouter.post(
  "/:entityId/approve",
  ah(async (req, res) => {
    if (req.campaignRole !== "GM") {
      res.status(403).json({ error: "Réservé au MJ" });
      return;
    }
    const campaignId = campaignIdOf(req);
    const entityId = String(req.params.entityId);
    const existing = await findEntityInCampaign(campaignId, entityId);
    if (!existing) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }
    const entity = await prisma.entity.update({ where: { id: entityId }, data: { approved: true } });
    notify(campaignId, entity.id);
    res.json({ entity });
  })
);

entitiesRouter.delete(
  "/:entityId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entityId = String(req.params.entityId);
    const existing = await findEntityInCampaign(campaignId, entityId);
    if (!existing) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }

    const isGm = req.campaignRole === "GM";
    if (!isGm && (existing.ownerId !== req.user!.userId || existing.approved)) {
      res.status(403).json({ error: "Suppression non autorisée" });
      return;
    }
    await prisma.entity.delete({ where: { id: entityId } });
    notify(campaignId, entityId);
    res.json({ ok: true });
  })
);

entitiesRouter.post(
  "/:entityId/statuses",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entityId = String(req.params.entityId);
    const entity = await findEntityInCampaign(campaignId, entityId);
    if (!entity) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, entity.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }

    const name = text(req.body?.name, 60);
    if (!name) {
      res.status(400).json({ error: "Nom du statut requis" });
      return;
    }
    const description = req.body?.description === undefined ? "" : req.body.description;
    if (typeof description !== "string" || description.length > 500) {
      res.status(400).json({ error: "Description du statut invalide" });
      return;
    }
    const modifiers = req.body?.modifiers === undefined ? {} : req.body.modifiers;
    if (!isPlainObject(modifiers)) {
      res.status(400).json({ error: "Modificateurs invalides" });
      return;
    }

    const status = await prisma.statusEffect.create({
      data: {
        entityId,
        name,
        description,
        modifiers: modifiers as Prisma.InputJsonValue,
        hiddenToPlayers: req.campaignRole === "GM" ? Boolean(req.body?.hiddenToPlayers) : false,
      },
    });
    notify(campaignId, entityId);
    res.status(201).json({ status });
  })
);

entitiesRouter.delete(
  "/:entityId/statuses/:statusId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const status = await prisma.statusEffect.findUnique({
      where: { id: String(req.params.statusId) },
      include: { entity: true },
    });
    if (!status || status.entity.campaignId !== campaignId || status.entityId !== String(req.params.entityId)) {
      res.status(404).json({ error: "Statut introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, status.entity.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }
    await prisma.statusEffect.delete({ where: { id: status.id } });
    notify(campaignId, status.entityId);
    res.json({ ok: true });
  })
);

entitiesRouter.post(
  "/:entityId/inventory",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const ownerEntityId = String(req.params.entityId);
    const owner = await findEntityInCampaign(campaignId, ownerEntityId);
    if (!owner) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, owner.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }

    const itemEntityId = req.body?.itemEntityId == null ? null : String(req.body.itemEntityId);
    if (!itemEntityId) {
      res.status(400).json({ error: "Objet requis" });
      return;
    }
    const item = await findEntityInCampaign(campaignId, itemEntityId);
    if (!item || item.type !== "ITEM") {
      res.status(400).json({ error: "Objet introuvable dans cette partie" });
      return;
    }

    const quantity = Math.min(999, Math.max(1, Number(req.body?.quantity) || 1));
    const inventoryItem = await prisma.inventoryItem.upsert({
      where: { ownerEntityId_itemEntityId: { ownerEntityId, itemEntityId } },
      create: { ownerEntityId, itemEntityId, quantity, equipped: Boolean(req.body?.equipped) },
      update: { quantity: { increment: quantity } },
      include: { itemEntity: true },
    });
    notify(campaignId, ownerEntityId);
    res.status(201).json({ item: inventoryItem });
  })
);

entitiesRouter.patch(
  "/:entityId/inventory/:invId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const inv = await findInventoryInCampaign(campaignId, String(req.params.invId));
    if (!inv || inv.ownerEntityId !== String(req.params.entityId)) {
      res.status(404).json({ error: "Objet d'inventaire introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, inv.ownerEntity.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }

    const data: Record<string, unknown> = {};
    if (req.body?.quantity !== undefined) {
      const quantity = Number(req.body.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
        res.status(400).json({ error: "Quantité invalide" });
        return;
      }
      data.quantity = quantity;
    }
    if (req.body?.equipped !== undefined) data.equipped = Boolean(req.body.equipped);

    const item = await prisma.inventoryItem.update({
      where: { id: inv.id },
      data,
      include: { itemEntity: true },
    });
    notify(campaignId, inv.ownerEntityId);
    res.json({ item });
  })
);

entitiesRouter.post(
  "/:entityId/inventory/:invId/transfer",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const source = await findInventoryInCampaign(campaignId, String(req.params.invId));
    if (!source || source.ownerEntityId !== String(req.params.entityId)) {
      res.status(404).json({ error: "Objet d'inventaire introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, source.ownerEntity.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }

    const targetEntityId = req.body?.targetEntityId == null ? null : String(req.body.targetEntityId);
    const target = targetEntityId ? await findEntityInCampaign(campaignId, targetEntityId) : null;
    if (!target || (target.type !== "CHARACTER" && target.type !== "NPC")) {
      res.status(400).json({ error: "Destinataire invalide" });
      return;
    }
    if (target.id === source.ownerEntityId) {
      res.status(400).json({ error: "Destinataire identique" });
      return;
    }

    const requested = Math.max(1, Number(req.body?.quantity) || 1);
    const qty = Math.min(requested, source.quantity);

    await prisma.$transaction(async (tx) => {
      if (source.quantity <= qty) {
        await tx.inventoryItem.delete({ where: { id: source.id } });
      } else {
        await tx.inventoryItem.update({
          where: { id: source.id },
          data: { quantity: source.quantity - qty },
        });
      }
      await tx.inventoryItem.upsert({
        where: {
          ownerEntityId_itemEntityId: { ownerEntityId: target.id, itemEntityId: source.itemEntityId },
        },
        create: { ownerEntityId: target.id, itemEntityId: source.itemEntityId, quantity: qty },
        update: { quantity: { increment: qty } },
      });
    });

    notify(campaignId, source.ownerEntityId);
    res.json({ ok: true });
  })
);

entitiesRouter.delete(
  "/:entityId/inventory/:invId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const inv = await findInventoryInCampaign(campaignId, String(req.params.invId));
    if (!inv || inv.ownerEntityId !== String(req.params.entityId)) {
      res.status(404).json({ error: "Objet d'inventaire introuvable" });
      return;
    }
    if (!canManage(req.campaignRole, inv.ownerEntity.ownerId, req.user!.userId)) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }
    await prisma.inventoryItem.delete({ where: { id: inv.id } });
    notify(campaignId, inv.ownerEntityId);
    res.json({ ok: true });
  })
);

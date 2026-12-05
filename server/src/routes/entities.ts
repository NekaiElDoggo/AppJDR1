import { Router } from "express";
import { prisma } from "../index.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignMember } from "../middleware/campaign.js";
import { sanitizeEntityForRole } from "../utils/sanitize.js";

export const entitiesRouter = Router({ mergeParams: true });
entitiesRouter.use(requireAuth, requireCampaignMember);

entitiesRouter.get("/", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const entities = await prisma.entity.findMany({
    where: { campaignId },
    include: {
      statuses: true,
      inventoryOwned: {
        include: { itemEntity: { select: { id: true, name: true, imageUrl: true, hiddenToPlayers: true } } },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const safe = entities
    .filter((e) => req.campaignRole === "GM" || e.approved || e.ownerId === req.user!.userId)
    .map((e) => sanitizeEntityForRole(e, req.campaignRole!, req.user!.userId))
    .filter((e): e is NonNullable<typeof e> => e !== null);

  res.json({ entities: safe });
});

entitiesRouter.post("/", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { type, name, templateId, imageUrl, data, hiddenFields, hiddenToPlayers } = req.body ?? {};
  if (!type || !name) {
    res.status(400).json({ error: "Type et nom requis" });
    return;
  }

  const isGm = req.campaignRole === "GM";
  if (isGm && type === "CHARACTER") {
    res.status(403).json({ error: "Le MJ ne peut pas créer de fiche joueur" });
    return;
  }
  if (!isGm && type !== "CHARACTER") {
    res.status(403).json({ error: "Seul le MJ peut créer ce type d'entité" });
    return;
  }

  const cleanName = String(name).trim();
  const duplicate = await prisma.entity.findFirst({
    where: { campaignId, name: { equals: cleanName, mode: "insensitive" } },
  });
  if (duplicate) {
    res.status(409).json({ error: "Une fiche avec ce nom existe déjà dans la partie" });
    return;
  }

  const approved = isGm;

  const entity = await prisma.entity.create({
    data: {
      campaignId,
      templateId: templateId || null,
      ownerId: isGm ? null : req.user!.userId,
      type,
      name: cleanName,
      imageUrl: imageUrl || null,
      data: data ?? {},
      hiddenFields: isGm && Array.isArray(hiddenFields) ? hiddenFields : [],
      hiddenToPlayers: isGm ? Boolean(hiddenToPlayers) : false,
      approved,
    },
    include: { statuses: true, inventoryOwned: { include: { itemEntity: true } } },
  });

  res.status(201).json({ entity, pendingApproval: !approved });
});

entitiesRouter.patch("/:entityId", async (req, res) => {
  const entityId = String(req.params.entityId);
  const existing = await prisma.entity.findUnique({ where: { id: entityId } });
  if (!existing) {
    res.status(404).json({ error: "Entité introuvable" });
    return;
  }

  const isGm = req.campaignRole === "GM";
  if (!isGm && existing.ownerId !== req.user!.userId) {
    res.status(403).json({ error: "Modification non autorisée" });
    return;
  }
  if (!isGm && existing.approved) {
    res.status(403).json({ error: "Une fiche validée ne peut être modifiée que par le MJ" });
    return;
  }

  const { name, imageUrl, data, hiddenFields, hiddenToPlayers } = req.body ?? {};
  const updateData: Record<string, unknown> = {};
  if (name !== undefined) updateData.name = String(name).trim();
  if (imageUrl !== undefined) updateData.imageUrl = imageUrl || null;
  if (data !== undefined) updateData.data = data;
  if (isGm && hiddenFields !== undefined) updateData.hiddenFields = hiddenFields;
  if (isGm && hiddenToPlayers !== undefined) updateData.hiddenToPlayers = Boolean(hiddenToPlayers);

  const updated = await prisma.entity.update({
    where: { id: entityId },
    data: updateData,
    include: { statuses: true, inventoryOwned: { include: { itemEntity: true } } },
  });

  res.json({ entity: sanitizeEntityForRole(updated, req.campaignRole!, req.user!.userId) });
});

entitiesRouter.post("/:entityId/approve", async (req, res) => {
  if (req.campaignRole !== "GM") {
    res.status(403).json({ error: "Réservé au MJ" });
    return;
  }
  const entity = await prisma.entity.update({
    where: { id: String(req.params.entityId) },
    data: { approved: true },
  });
  res.json({ entity });
});

entitiesRouter.delete("/:entityId", async (req, res) => {
  const entityId = String(req.params.entityId);
  const existing = await prisma.entity.findUnique({ where: { id: entityId } });
  if (!existing) {
    res.status(404).json({ error: "Entité introuvable" });
    return;
  }
  if (req.campaignRole !== "GM" && existing.ownerId !== req.user!.userId) {
    res.status(403).json({ error: "Suppression non autorisée" });
    return;
  }
  await prisma.entity.delete({ where: { id: entityId } });
  res.json({ ok: true });
});

entitiesRouter.post("/:entityId/statuses", async (req, res) => {
  const entityId = String(req.params.entityId);
  const { name, description, modifiers, hiddenToPlayers } = req.body ?? {};
  if (!name) {
    res.status(400).json({ error: "Nom du statut requis" });
    return;
  }
  const status = await prisma.statusEffect.create({
    data: {
      entityId,
      name: String(name).trim(),
      description: description ? String(description) : "",
      modifiers: modifiers ?? {},
      hiddenToPlayers: req.campaignRole === "GM" ? Boolean(hiddenToPlayers) : false,
    },
  });
  res.status(201).json({ status });
});

entitiesRouter.delete("/:entityId/statuses/:statusId", async (req, res) => {
  await prisma.statusEffect.delete({ where: { id: String(req.params.statusId) } });
  res.json({ ok: true });
});

entitiesRouter.post("/:entityId/inventory", async (req, res) => {
  const ownerEntityId = String(req.params.entityId);
  const { itemEntityId, quantity, equipped } = req.body ?? {};
  if (!itemEntityId) {
    res.status(400).json({ error: "Objet requis" });
    return;
  }

  const item = await prisma.inventoryItem.upsert({
    where: { ownerEntityId_itemEntityId: { ownerEntityId, itemEntityId: String(itemEntityId) } },
    create: {
      ownerEntityId,
      itemEntityId: String(itemEntityId),
      quantity: Math.max(1, Number(quantity) || 1),
      equipped: Boolean(equipped),
    },
    update: {
      quantity: { increment: Math.max(1, Number(quantity) || 1) },
    },
    include: { itemEntity: true },
  });
  res.status(201).json({ item });
});

entitiesRouter.patch("/:entityId/inventory/:invId", async (req, res) => {
  const invId = String(req.params.invId);
  const { quantity, equipped } = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (quantity !== undefined) data.quantity = Math.max(1, Number(quantity));
  if (equipped !== undefined) data.equipped = Boolean(equipped);

  const item = await prisma.inventoryItem.update({
    where: { id: invId },
    data,
    include: { itemEntity: true },
  });
  res.json({ item });
});

entitiesRouter.post("/:entityId/inventory/:invId/transfer", async (req, res) => {
  const invId = String(req.params.invId);
  const { targetEntityId, quantity } = req.body ?? {};
  const qty = Math.max(1, Number(quantity) || 1);

  const source = await prisma.inventoryItem.findUnique({ where: { id: invId } });
  if (!source || !targetEntityId) {
    res.status(400).json({ error: "Transfert invalide" });
    return;
  }

  await prisma.$transaction(async (tx) => {
    if (source.quantity <= qty) {
      await tx.inventoryItem.delete({ where: { id: invId } });
    } else {
      await tx.inventoryItem.update({
        where: { id: invId },
        data: { quantity: source.quantity - qty },
      });
    }
    await tx.inventoryItem.upsert({
      where: {
        ownerEntityId_itemEntityId: { ownerEntityId: String(targetEntityId), itemEntityId: source.itemEntityId },
      },
      create: { ownerEntityId: String(targetEntityId), itemEntityId: source.itemEntityId, quantity: qty },
      update: { quantity: { increment: qty } },
    });
  });

  res.json({ ok: true });
});

entitiesRouter.delete("/:entityId/inventory/:invId", async (req, res) => {
  await prisma.inventoryItem.delete({ where: { id: String(req.params.invId) } });
  res.json({ ok: true });
});

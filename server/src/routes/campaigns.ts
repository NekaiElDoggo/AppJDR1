import { Router } from "express";
import type { Request } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { emitTo, syncMemberRooms } from "../socket.js";
import { ah } from "../utils/http.js";
import { normalizeBonuses } from "../utils/bonuses.js";
import {
  clampGridSize,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  normalizeFog,
  normalizeTiles,
} from "../utils/mapGrid.js";
import { isEntityType, isPlainObject, stringArray, text } from "../utils/validate.js";

export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);

const memberUserSelect = { id: true, username: true, avatarUrl: true } as const;

function parseCampaignFields(body: unknown) {
  const input = isPlainObject(body) ? body : {};
  const name = text(input.name, 100);
  if (!name) return { error: "Le nom de la partie est requis (100 caractères max)" } as const;
  const description = input.description === undefined ? "" : input.description;
  if (typeof description !== "string" || description.length > 5000) {
    return { error: "Description invalide (5000 caractères max)" } as const;
  }
  let coverUrl: string | null = null;
  if (input.coverUrl !== undefined && input.coverUrl !== null && input.coverUrl !== "") {
    if (typeof input.coverUrl !== "string" || input.coverUrl.length > 2048) {
      return { error: "URL de couverture invalide" } as const;
    }
    coverUrl = input.coverUrl.trim();
  }
  return { name, description: description.trim(), coverUrl } as const;
}

campaignsRouter.get(
  "/",
  ah(async (req, res) => {
    const memberships = await prisma.campaignMember.findMany({
      where: { userId: req.user!.userId },
      include: {
        campaign: {
          include: {
            _count: { select: { members: true, entities: true } },
          },
        },
      },
      orderBy: { joinedAt: "desc" },
    });

    const campaigns = memberships.map((m) => ({
      ...m.campaign,
      myRole: m.role,
    }));

    res.json({ campaigns });
  })
);

campaignsRouter.post(
  "/",
  ah(async (req, res) => {
    const parsed = parseCampaignFields(req.body);
    if ("error" in parsed) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const campaign = await prisma.campaign.create({
      data: {
        name: parsed.name,
        description: parsed.description,
        coverUrl: parsed.coverUrl,
        ownerId: req.user!.userId,
        members: {
          create: { userId: req.user!.userId, role: "GM" },
        },
      },
    });

    res.status(201).json({ campaign: { ...campaign, myRole: "GM" } });
  })
);

campaignsRouter.post(
  "/import",
  ah(async (req, res) => {
    const payload = req.body;
    const campaignInput = isPlainObject(payload) ? payload.campaign : null;
    if (!isPlainObject(payload) || !isPlainObject(campaignInput)) {
      res.status(400).json({ error: "Format JSON de campagne invalide" });
      return;
    }
    if (payload.version !== undefined && payload.version !== 1) {
      res.status(400).json({ error: "Version de fichier non prise en charge" });
      return;
    }

    const campaignName = text(campaignInput.name, 100);
    if (!campaignName) {
      res.status(400).json({ error: "Format JSON de campagne invalide" });
      return;
    }

    const templates = Array.isArray(payload.templates) ? payload.templates : [];
    const entities = Array.isArray(payload.entities) ? payload.entities : [];
    const articles = Array.isArray(payload.articles) ? payload.articles : [];
    const maps = Array.isArray(payload.maps) ? payload.maps : [];

    for (const tpl of templates) {
      if (!isPlainObject(tpl) || !text(tpl.name, 100) || !isEntityType(tpl.entityType)) {
        res.status(400).json({ error: "Modèle de fiche invalide dans l'import" });
        return;
      }
    }
    for (const ent of entities) {
      if (!isPlainObject(ent) || !isEntityType(ent.type) || !text(ent.name, 100)) {
        res.status(400).json({ error: "Entité invalide dans l'import" });
        return;
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          name: `${campaignName} (Import)`.slice(0, 100),
          description: typeof campaignInput.description === "string" ? campaignInput.description.slice(0, 5000) : "",
          coverUrl: typeof campaignInput.coverUrl === "string" ? campaignInput.coverUrl.slice(0, 2048) : null,
          ownerId: req.user!.userId,
          members: { create: { userId: req.user!.userId, role: "GM" } },
        },
      });

      const templateIdMap = new Map<string, string>();
      for (const tpl of templates) {
        if (!isPlainObject(tpl)) continue;
        const createdTpl = await tx.sheetTemplate.create({
          data: {
            campaignId: campaign.id,
            name: text(tpl.name, 100)!,
            entityType: tpl.entityType as Prisma.SheetTemplateCreateInput["entityType"],
            isPreset: Boolean(tpl.isPreset),
            fields: (Array.isArray(tpl.fields) ? tpl.fields : []) as Prisma.InputJsonValue,
          },
        });
        if (typeof tpl.id === "string") templateIdMap.set(tpl.id, createdTpl.id);
      }

      const entityIdMap = new Map<string, string>();
      for (const ent of entities) {
        if (!isPlainObject(ent)) continue;
        const created = await tx.entity.create({
          data: {
            campaignId: campaign.id,
            templateId:
              typeof ent.templateId === "string" ? (templateIdMap.get(ent.templateId) ?? null) : null,
            type: ent.type as Prisma.EntityCreateInput["type"],
            name: text(ent.name, 100)!,
            imageUrl: typeof ent.imageUrl === "string" ? ent.imageUrl.slice(0, 2048) : null,
            data: (isPlainObject(ent.data) ? ent.data : {}) as Prisma.InputJsonValue,
            hiddenFields: stringArray(ent.hiddenFields) ?? [],
            hiddenToPlayers: Boolean(ent.hiddenToPlayers),
            approved: ent.approved !== false,
            bonuses: (normalizeBonuses(ent.bonuses) ?? []) as unknown as Prisma.InputJsonValue,
          },
        });
        if (typeof ent.id === "string") entityIdMap.set(ent.id, created.id);

        if (Array.isArray(ent.statuses)) {
          for (const status of ent.statuses) {
            if (!isPlainObject(status) || !text(status.name, 60)) continue;
            await tx.statusEffect.create({
              data: {
                entityId: created.id,
                name: text(status.name, 60)!,
                description: typeof status.description === "string" ? status.description.slice(0, 500) : "",
                modifiers: (isPlainObject(status.modifiers) ? status.modifiers : {}) as Prisma.InputJsonValue,
                hiddenToPlayers: Boolean(status.hiddenToPlayers),
              },
            });
          }
        }

        if (Array.isArray(ent.inventory)) {
          for (const inv of ent.inventory) {
            if (!isPlainObject(inv) || typeof inv.itemEntityId !== "string") continue;
            const itemEntityId = entityIdMap.get(inv.itemEntityId);
            if (!itemEntityId) continue;
            await tx.inventoryItem.create({
              data: {
                ownerEntityId: created.id,
                itemEntityId,
                quantity: Math.min(999, Math.max(1, Number(inv.quantity) || 1)),
                equipped: Boolean(inv.equipped),
              },
            });
          }
        }
      }

      for (const map of maps) {
        if (!isPlainObject(map) || typeof map.locationEntityId !== "string") continue;
        const locationEntityId = entityIdMap.get(map.locationEntityId);
        if (!locationEntityId) continue;
        const cols = clampGridSize(map.cols, DEFAULT_COLS);
        const rows = clampGridSize(map.rows, DEFAULT_ROWS);
        await tx.map.create({
          data: {
            locationEntityId,
            imageUrl: typeof map.imageUrl === "string" ? map.imageUrl.slice(0, 2048) : "",
            cols,
            rows,
            fogOfWar: (normalizeFog(map.fogOfWar, cols, rows) ?? []) as Prisma.InputJsonValue,
            markers: (Array.isArray(map.markers) ? map.markers : []) as Prisma.InputJsonValue,
            tiles: (normalizeTiles(map.tiles, cols, rows) ?? {}) as Prisma.InputJsonValue,
          },
        });
      }

      for (const art of articles) {
        if (!isPlainObject(art) || !text(art.title, 200)) continue;
        await tx.article.create({
          data: {
            campaignId: campaign.id,
            authorId: req.user!.userId,
            title: text(art.title, 200)!,
            content: typeof art.content === "string" ? art.content : "",
            published: Boolean(art.published),
          },
        });
      }

      return campaign;
    });

    res.status(201).json({ campaign: { ...created, myRole: "GM" } });
  })
);

campaignsRouter.get(
  "/:id",
  requireCampaignMember,
  ah(async (req, res) => {
    const id = String(req.params.id);
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        members: {
          include: {
            user: { select: memberUserSelect },
          },
          orderBy: { joinedAt: "asc" },
        },
      },
    });
    if (!campaign) {
      res.status(404).json({ error: "Partie introuvable" });
      return;
    }
    res.json({ campaign, myRole: req.campaignRole });
  })
);

campaignsRouter.patch(
  "/:id",
  requireCampaignMember,
  requireCampaignGm,
  ah(async (req, res) => {
    const id = String(req.params.id);
    const input = isPlainObject(req.body) ? req.body : {};
    const data: Record<string, unknown> = {};

    if (input.name !== undefined) {
      const name = text(input.name, 100);
      if (!name) {
        res.status(400).json({ error: "Nom invalide" });
        return;
      }
      data.name = name;
    }
    if (input.description !== undefined) {
      if (typeof input.description !== "string" || input.description.length > 5000) {
        res.status(400).json({ error: "Description invalide" });
        return;
      }
      data.description = input.description.trim();
    }
    if (input.coverUrl !== undefined) {
      if (input.coverUrl === null || input.coverUrl === "") {
        data.coverUrl = null;
      } else if (typeof input.coverUrl === "string" && input.coverUrl.length <= 2048) {
        data.coverUrl = input.coverUrl.trim();
      } else {
        res.status(400).json({ error: "URL de couverture invalide" });
        return;
      }
    }

    const campaign = await prisma.campaign.update({ where: { id }, data });
    res.json({ campaign });
  })
);

campaignsRouter.delete(
  "/:id",
  requireCampaignMember,
  requireCampaignGm,
  ah(async (req, res) => {
    const id = String(req.params.id);
    const members = await prisma.campaignMember.findMany({ where: { campaignId: id }, select: { userId: true } });
    await prisma.campaign.delete({ where: { id } });
    for (const member of members) await syncMemberRooms(id, member.userId, null);
    res.json({ ok: true });
  })
);

campaignsRouter.post(
  "/:id/members",
  requireCampaignMember,
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = String(req.params.id);
    const identifier = text(req.body?.identifier, 254);
    if (!identifier) {
      res.status(400).json({ error: "Email ou pseudo requis" });
      return;
    }
    const role = req.body?.role === "GM" ? "GM" : "PLAYER";

    const target = await prisma.user.findFirst({
      where: {
        OR: [
          { email: identifier.toLowerCase() },
          { username: { equals: identifier, mode: "insensitive" } },
        ],
      },
    });
    if (!target) {
      res.status(404).json({ error: "Utilisateur introuvable" });
      return;
    }

    const existing = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId, userId: target.id } },
    });
    if (existing) {
      res.status(409).json({ error: "Cet utilisateur est déjà membre de la partie" });
      return;
    }

    const member = await prisma.campaignMember.create({
      data: { campaignId, userId: target.id, role },
      include: { user: { select: memberUserSelect } },
    });
    await syncMemberRooms(campaignId, target.id, member.role);
    res.status(201).json({ member });
  })
);

campaignsRouter.patch(
  "/:id/members/:userId",
  requireCampaignMember,
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = String(req.params.id);
    const userId = String(req.params.userId);
    const { role } = req.body ?? {};
    if (role !== "GM" && role !== "PLAYER") {
      res.status(400).json({ error: "Rôle invalide" });
      return;
    }

    if (role === "PLAYER") {
      const gmCount = await prisma.campaignMember.count({ where: { campaignId, role: "GM" } });
      const target = await prisma.campaignMember.findUnique({
        where: { campaignId_userId: { campaignId, userId } },
      });
      if (target?.role === "GM" && gmCount <= 1) {
        res.status(400).json({ error: "La partie doit garder au moins un MJ" });
        return;
      }
    }

    const member = await prisma.campaignMember.update({
      where: { campaignId_userId: { campaignId, userId } },
      data: { role },
      include: { user: { select: memberUserSelect } },
    });
    await syncMemberRooms(campaignId, userId, member.role);
    res.json({ member });
  })
);

campaignsRouter.delete(
  "/:id/members/:userId",
  requireCampaignMember,
  ah(async (req, res) => {
    const campaignId = String(req.params.id);
    const userId = String(req.params.userId);
    if (req.campaignRole !== "GM" && req.user!.userId !== userId) {
      res.status(403).json({ error: "Action non autorisée" });
      return;
    }

    const target = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId, userId } },
    });
    if (!target) {
      res.status(404).json({ error: "Membre introuvable" });
      return;
    }
    if (target.role === "GM") {
      const gmCount = await prisma.campaignMember.count({ where: { campaignId, role: "GM" } });
      if (gmCount <= 1) {
        res.status(400).json({ error: "La partie doit garder au moins un MJ" });
        return;
      }
    }

    await prisma.campaignMember.delete({ where: { campaignId_userId: { campaignId, userId } } });
    await syncMemberRooms(campaignId, userId, null);
    emitTo(`campaign:${campaignId}`, "member_removed", { userId });
    res.json({ ok: true });
  })
);

campaignsRouter.get(
  "/:id/export",
  requireCampaignMember,
  requireCampaignGm,
  ah(async (req, res) => {
    const id = String(req.params.id);
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      select: { name: true, description: true, coverUrl: true },
    });
    const templates = await prisma.sheetTemplate.findMany({ where: { campaignId: id } });
    const entities = await prisma.entity.findMany({
      where: { campaignId: id },
      include: { statuses: true, inventoryOwned: true },
    });
    const articles = await prisma.article.findMany({ where: { campaignId: id } });
    const maps = await prisma.map.findMany({ where: { location: { campaignId: id } } });

    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      campaign,
      templates,
      entities: entities.map(({ inventoryOwned, ...entity }) => ({
        ...entity,
        inventory: inventoryOwned.map((inv) => ({
          itemEntityId: inv.itemEntityId,
          quantity: inv.quantity,
          equipped: inv.equipped,
        })),
      })),
      maps,
      articles,
    });
  })
);

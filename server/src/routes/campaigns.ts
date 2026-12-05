import { Router } from "express";
import { prisma } from "../index.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";

export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);

campaignsRouter.get("/", async (req, res) => {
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
});

campaignsRouter.post("/", async (req, res) => {
  const { name, description, coverUrl } = req.body ?? {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: "Le nom de la partie est requis" });
    return;
  }

  const campaign = await prisma.campaign.create({
    data: {
      name: String(name).trim(),
      description: description ? String(description).trim() : "",
      coverUrl: coverUrl ? String(coverUrl).trim() : null,
      ownerId: req.user!.userId,
      members: {
        create: { userId: req.user!.userId, role: "GM" },
      },
    },
  });

  res.status(201).json({ campaign: { ...campaign, myRole: "GM" } });
});

campaignsRouter.post("/import", async (req, res) => {
  const payload = req.body;
  if (!payload?.campaign?.name) {
    res.status(400).json({ error: "Format JSON de campagne invalide" });
    return;
  }

  const created = await prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.create({
      data: {
        name: `${String(payload.campaign.name)} (Import)`,
        description: String(payload.campaign.description ?? ""),
        coverUrl: payload.campaign.coverUrl ?? null,
        ownerId: req.user!.userId,
        members: { create: { userId: req.user!.userId, role: "GM" } },
      },
    });

    const templateIdMap = new Map<string, string>();
    if (Array.isArray(payload.templates)) {
      for (const tpl of payload.templates) {
        const createdTpl = await tx.sheetTemplate.create({
          data: {
            campaignId: campaign.id,
            name: String(tpl.name),
            entityType: tpl.entityType,
            isPreset: Boolean(tpl.isPreset),
            fields: tpl.fields ?? [],
          },
        });
        if (tpl.id) templateIdMap.set(tpl.id, createdTpl.id);
      }
    }

    if (Array.isArray(payload.entities)) {
      for (const ent of payload.entities) {
        await tx.entity.create({
          data: {
            campaignId: campaign.id,
            templateId: ent.templateId ? (templateIdMap.get(ent.templateId) ?? null) : null,
            type: ent.type,
            name: String(ent.name),
            imageUrl: ent.imageUrl ?? null,
            data: ent.data ?? {},
            hiddenFields: ent.hiddenFields ?? [],
            hiddenToPlayers: Boolean(ent.hiddenToPlayers),
          },
        });
      }
    }

    if (Array.isArray(payload.articles)) {
      for (const art of payload.articles) {
        await tx.article.create({
          data: {
            campaignId: campaign.id,
            authorId: req.user!.userId,
            title: String(art.title),
            content: String(art.content ?? ""),
            published: Boolean(art.published),
          },
        });
      }
    }

    return campaign;
  });

  res.status(201).json({ campaign: { ...created, myRole: "GM" } });
});

campaignsRouter.get("/:id", requireCampaignMember, async (req, res) => {
  const id = String(req.params.id);
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: {
      members: {
        include: {
          user: { select: { id: true, username: true, email: true, avatarUrl: true } },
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
});

campaignsRouter.patch("/:id", requireCampaignMember, requireCampaignGm, async (req, res) => {
  const id = String(req.params.id);
  const { name, description, coverUrl } = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (name !== undefined) data.name = String(name).trim();
  if (description !== undefined) data.description = String(description).trim();
  if (coverUrl !== undefined) data.coverUrl = coverUrl ? String(coverUrl).trim() : null;

  const campaign = await prisma.campaign.update({ where: { id }, data });
  res.json({ campaign });
});

campaignsRouter.delete("/:id", requireCampaignMember, requireCampaignGm, async (req, res) => {
  await prisma.campaign.delete({ where: { id: String(req.params.id) } });
  res.json({ ok: true });
});

campaignsRouter.post("/:id/members", requireCampaignMember, requireCampaignGm, async (req, res) => {
  const campaignId = String(req.params.id);
  const { identifier, role } = req.body ?? {};
  if (!identifier) {
    res.status(400).json({ error: "Email ou pseudo requis" });
    return;
  }

  const target = await prisma.user.findFirst({
    where: {
      OR: [{ email: String(identifier).trim().toLowerCase() }, { username: String(identifier).trim() }],
    },
  });
  if (!target) {
    res.status(404).json({ error: "Utilisateur introuvable" });
    return;
  }

  try {
    const member = await prisma.campaignMember.create({
      data: {
        campaignId,
        userId: target.id,
        role: role === "GM" ? "GM" : "PLAYER",
      },
      include: { user: { select: { id: true, username: true, email: true, avatarUrl: true } } },
    });
    res.status(201).json({ member });
  } catch {
    res.status(409).json({ error: "Cet utilisateur est déjà membre de la partie" });
  }
});

campaignsRouter.patch("/:id/members/:userId", requireCampaignMember, requireCampaignGm, async (req, res) => {
  const campaignId = String(req.params.id);
  const userId = String(req.params.userId);
  const { role } = req.body ?? {};
  if (role !== "GM" && role !== "PLAYER") {
    res.status(400).json({ error: "Rôle invalide" });
    return;
  }

  const member = await prisma.campaignMember.update({
    where: { campaignId_userId: { campaignId, userId } },
    data: { role },
    include: { user: { select: { id: true, username: true, email: true, avatarUrl: true } } },
  });
  res.json({ member });
});

campaignsRouter.delete("/:id/members/:userId", requireCampaignMember, async (req, res) => {
  const campaignId = String(req.params.id);
  const userId = String(req.params.userId);
  if (req.campaignRole !== "GM" && req.user!.userId !== userId) {
    res.status(403).json({ error: "Action non autorisée" });
    return;
  }
  await prisma.campaignMember.delete({
    where: { campaignId_userId: { campaignId, userId } },
  });
  res.json({ ok: true });
});

campaignsRouter.get("/:id/export", requireCampaignMember, requireCampaignGm, async (req, res) => {
  const id = String(req.params.id);
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: { name: true, description: true, coverUrl: true },
  });
  const templates = await prisma.sheetTemplate.findMany({ where: { campaignId: id } });
  const entities = await prisma.entity.findMany({ where: { campaignId: id } });
  const articles = await prisma.article.findMany({ where: { campaignId: id } });

  res.json({
    version: 1,
    exportedAt: new Date().toISOString(),
    campaign,
    templates,
    entities,
    articles,
  });
});

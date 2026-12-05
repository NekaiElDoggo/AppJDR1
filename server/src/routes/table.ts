import { Router } from "express";
import { io, prisma } from "../index.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { rollDiceExpression } from "../utils/dice.js";
import { sanitizeEntityForRole } from "../utils/sanitize.js";

export const tableRouter = Router({ mergeParams: true });
tableRouter.use(requireAuth, requireCampaignMember);

// --- Articles ---
tableRouter.get("/articles", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const articles = await prisma.article.findMany({
    where: {
      campaignId,
      ...(req.campaignRole === "GM" ? {} : { published: true }),
    },
    include: { author: { select: { id: true, username: true } } },
    orderBy: { createdAt: "desc" },
  });
  res.json({ articles });
});

tableRouter.post("/articles", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { title, content, published } = req.body ?? {};
  if (!title) {
    res.status(400).json({ error: "Titre requis" });
    return;
  }
  const article = await prisma.article.create({
    data: {
      campaignId,
      authorId: req.user!.userId,
      title: String(title).trim(),
      content: String(content ?? ""),
      published: Boolean(published),
    },
    include: { author: { select: { id: true, username: true } } },
  });
  res.status(201).json({ article });
});

tableRouter.patch("/articles/:articleId", requireCampaignGm, async (req, res) => {
  const { title, content, published } = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (title !== undefined) data.title = String(title).trim();
  if (content !== undefined) data.content = String(content);
  if (published !== undefined) data.published = Boolean(published);

  const article = await prisma.article.update({
    where: { id: String(req.params.articleId) },
    data,
  });
  res.json({ article });
});

tableRouter.delete("/articles/:articleId", requireCampaignGm, async (req, res) => {
  await prisma.article.delete({ where: { id: String(req.params.articleId) } });
  res.json({ ok: true });
});

// --- Chat history ---
tableRouter.get("/messages", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const userId = req.user!.userId;
  const messages = await prisma.chatMessage.findMany({
    where: {
      campaignId,
      OR: [{ recipientId: null }, { senderId: userId }, { recipientId: userId }],
    },
    include: {
      sender: { select: { id: true, username: true } },
      recipient: { select: { id: true, username: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  res.json({ messages });
});

// --- Dice rolls ---
tableRouter.get("/dice", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const rolls = await prisma.diceRoll.findMany({
    where: {
      campaignId,
      ...(req.campaignRole === "GM" ? {} : { isSecretGm: false }),
    },
    include: { user: { select: { id: true, username: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  res.json({ rolls });
});

tableRouter.post("/dice/request", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { targetUserId, expression, reason } = req.body ?? {};
  if (!targetUserId || !rollDiceExpression(String(expression ?? ""))) {
    res.status(400).json({ error: "Joueur cible et expression de dé valides requis" });
    return;
  }
  const targetUser = await prisma.user.findUnique({
    where: { id: String(targetUserId) },
    select: { id: true, username: true },
  });
  if (!targetUser) {
    res.status(404).json({ error: "Joueur introuvable" });
    return;
  }
  const request = {
    requestId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    campaignId,
    targetUserId: targetUser.id,
    targetUsername: targetUser.username,
    expression: String(expression).trim(),
    reason: reason ? String(reason).trim() : "",
  };
  io.to(`campaign:${campaignId}`).emit("dice_request", request);
  res.status(201).json({ request });
});

tableRouter.post("/dice", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { expression, requestId } = req.body ?? {};
  if (req.campaignRole !== "GM" && !requestId) {
    res.status(403).json({ error: "Seul le MJ peut demander un lancer de dés aux joueurs" });
    return;
  }
  const result = rollDiceExpression(String(expression ?? ""));
  if (!result) {
    res.status(400).json({ error: "Expression de dé invalide (ex: 1d20, 2d6+3)" });
    return;
  }

  const isSecretGm = req.campaignRole === "GM";
  const roll = await prisma.diceRoll.create({
    data: {
      campaignId,
      userId: req.user!.userId,
      expression: String(expression).trim(),
      results: result as object,
      total: result.total,
      isSecretGm,
    },
    include: { user: { select: { id: true, username: true } } },
  });

  if (isSecretGm) {
    io.to(`campaign:${campaignId}:gm`).emit("dice_roll", roll);
  } else {
    io.to(`campaign:${campaignId}`).emit("dice_roll", roll);
    if (requestId) {
      io.to(`campaign:${campaignId}`).emit("dice_request_resolved", { requestId, roll });
    }
  }

  res.status(201).json({ roll });
});

// --- Initiative ---
tableRouter.get("/initiative", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const entries = await prisma.initiativeEntry.findMany({
    where: { campaignId },
    include: { entity: { include: { statuses: true } } },
    orderBy: [{ initiative: "desc" }, { sortOrder: "asc" }],
  });

  const safe = entries
    .map((entry) => {
      const safeEntity = sanitizeEntityForRole(entry.entity, req.campaignRole!, req.user!.userId);
      if (!safeEntity) return null;
      return { ...entry, entity: safeEntity };
    })
    .filter((e): e is NonNullable<typeof e> => e !== null);

  res.json({ entries: safe });
});

tableRouter.post("/initiative", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { entityId, initiative } = req.body ?? {};
  if (!entityId) {
    res.status(400).json({ error: "Entité requise" });
    return;
  }
  const entry = await prisma.initiativeEntry.create({
    data: { campaignId, entityId: String(entityId), initiative: Number(initiative) || 0 },
  });
  io.to(`campaign:${campaignId}`).emit("initiative_updated");
  res.status(201).json({ entry });
});

tableRouter.post("/initiative/next", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const entries = await prisma.initiativeEntry.findMany({
    where: { campaignId },
    orderBy: [{ initiative: "desc" }, { sortOrder: "asc" }],
  });
  if (entries.length === 0) {
    res.json({ ok: true });
    return;
  }
  const currentIdx = entries.findIndex((e) => e.isCurrentTurn);
  const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % entries.length;

  await prisma.$transaction([
    prisma.initiativeEntry.updateMany({ where: { campaignId }, data: { isCurrentTurn: false } }),
    prisma.initiativeEntry.update({ where: { id: entries[nextIdx].id }, data: { isCurrentTurn: true } }),
  ]);

  io.to(`campaign:${campaignId}`).emit("initiative_updated");
  res.json({ ok: true });
});

tableRouter.delete("/initiative/:entryId", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  await prisma.initiativeEntry.delete({ where: { id: String(req.params.entryId) } });
  io.to(`campaign:${campaignId}`).emit("initiative_updated");
  res.json({ ok: true });
});

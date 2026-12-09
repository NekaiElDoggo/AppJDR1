import { Router } from "express";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { emitTo } from "../socket.js";
import { rollDiceExpression } from "../utils/dice.js";
import { ah } from "../utils/http.js";
import { sanitizeEntityForRole } from "../utils/sanitize.js";
import { text } from "../utils/validate.js";

export const tableRouter = Router({ mergeParams: true });
tableRouter.use(requireAuth, requireCampaignMember);

function campaignIdOf(req: Request) {
  return String(req.params.id);
}

// --- Articles ---
tableRouter.get(
  "/articles",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const articles = await prisma.article.findMany({
      where: {
        campaignId,
        ...(req.campaignRole === "GM" ? {} : { published: true }),
      },
      include: { author: { select: { id: true, username: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json({ articles });
  })
);

tableRouter.post(
  "/articles",
  requireCampaignGm,
  ah(async (req, res) => {
    const title = text(req.body?.title, 200);
    if (!title) {
      res.status(400).json({ error: "Titre requis (200 caractères max)" });
      return;
    }
    const content = req.body?.content === undefined ? "" : req.body.content;
    if (typeof content !== "string" || content.length > 20000) {
      res.status(400).json({ error: "Contenu invalide" });
      return;
    }
    const article = await prisma.article.create({
      data: {
        campaignId: campaignIdOf(req),
        authorId: req.user!.userId,
        title,
        content,
        published: Boolean(req.body?.published),
      },
      include: { author: { select: { id: true, username: true } } },
    });
    res.status(201).json({ article });
  })
);

tableRouter.patch(
  "/articles/:articleId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const articleId = String(req.params.articleId);
    const existing = await prisma.article.findUnique({ where: { id: articleId } });
    if (!existing || existing.campaignId !== campaignId) {
      res.status(404).json({ error: "Article introuvable" });
      return;
    }

    const data: Record<string, unknown> = {};
    if (req.body?.title !== undefined) {
      const title = text(req.body.title, 200);
      if (!title) {
        res.status(400).json({ error: "Titre invalide" });
        return;
      }
      data.title = title;
    }
    if (req.body?.content !== undefined) {
      if (typeof req.body.content !== "string" || req.body.content.length > 20000) {
        res.status(400).json({ error: "Contenu invalide" });
        return;
      }
      data.content = req.body.content;
    }
    if (req.body?.published !== undefined) data.published = Boolean(req.body.published);

    const article = await prisma.article.update({ where: { id: articleId }, data });
    res.json({ article });
  })
);

tableRouter.delete(
  "/articles/:articleId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const existing = await prisma.article.findUnique({ where: { id: String(req.params.articleId) } });
    if (!existing || existing.campaignId !== campaignId) {
      res.status(404).json({ error: "Article introuvable" });
      return;
    }
    await prisma.article.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  })
);

// --- Chat history ---
tableRouter.get(
  "/messages",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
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
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({ messages: messages.reverse() });
  })
);

// --- Dice rolls ---
const DICE_REQUEST_TTL = 10 * 60 * 1000;
const pendingRequests = new Map<
  string,
  { campaignId: string; userId: string; expression: string; expiresAt: number }
>();

function pruneRequests() {
  const now = Date.now();
  for (const [id, request] of pendingRequests) {
    if (request.expiresAt <= now) pendingRequests.delete(id);
  }
}

tableRouter.get(
  "/dice",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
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
  })
);

tableRouter.post(
  "/dice/request",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const targetUserId = typeof req.body?.targetUserId === "string" ? req.body.targetUserId : null;
    const expression = text(req.body?.expression, 40);
    if (!targetUserId || !expression || !rollDiceExpression(expression)) {
      res.status(400).json({ error: "Joueur cible et expression de dé valides requis" });
      return;
    }

    const target = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId, userId: targetUserId } },
      include: { user: { select: { id: true, username: true } } },
    });
    if (!target) {
      res.status(404).json({ error: "Ce joueur n'est pas membre de la partie" });
      return;
    }

    pruneRequests();
    const request = {
      requestId: randomUUID(),
      campaignId,
      targetUserId: target.user.id,
      targetUsername: target.user.username,
      expression,
      reason: req.body?.reason ? String(req.body.reason).trim().slice(0, 200) : "",
    };
    pendingRequests.set(request.requestId, {
      campaignId,
      userId: request.targetUserId,
      expression,
      expiresAt: Date.now() + DICE_REQUEST_TTL,
    });

    emitTo(`campaign:${campaignId}`, "dice_request", request);
    res.status(201).json({ request });
  })
);

tableRouter.post(
  "/dice",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const isGm = req.campaignRole === "GM";
    let expression = text(req.body?.expression, 40);
    let requestId: string | null = null;

    if (!isGm) {
      requestId = typeof req.body?.requestId === "string" ? req.body.requestId : null;
      const pending = requestId ? pendingRequests.get(requestId) : undefined;
      if (
        !pending ||
        pending.campaignId !== campaignId ||
        pending.userId !== req.user!.userId ||
        pending.expiresAt <= Date.now()
      ) {
        res.status(403).json({ error: "Seul le MJ peut demander un lancer de dés aux joueurs" });
        return;
      }
      // L'expression demandée par le MJ est la seule valide.
      expression = pending.expression;
    }

    if (!expression) {
      res.status(400).json({ error: "Expression de dé requise" });
      return;
    }
    const result = rollDiceExpression(expression);
    if (!result) {
      res.status(400).json({ error: "Expression de dé invalide (ex: 1d20, 2d6+3)" });
      return;
    }

    if (requestId) pendingRequests.delete(requestId);
    const isSecretGm = isGm && req.body?.secret !== false;

    const roll = await prisma.diceRoll.create({
      data: {
        campaignId,
        userId: req.user!.userId,
        expression,
        results: result as unknown as Prisma.InputJsonValue,
        total: result.total,
        isSecretGm,
      },
      include: { user: { select: { id: true, username: true } } },
    });

    if (isSecretGm) {
      emitTo(`campaign:${campaignId}:gm`, "dice_roll", roll);
    } else {
      emitTo(`campaign:${campaignId}`, "dice_roll", roll);
      if (requestId) emitTo(`campaign:${campaignId}`, "dice_request_resolved", { requestId, roll });
    }

    res.status(201).json({ roll });
  })
);

// --- Initiative ---
tableRouter.get(
  "/initiative",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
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
  })
);

tableRouter.post(
  "/initiative",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entityId = typeof req.body?.entityId === "string" ? req.body.entityId : null;
    const initiative = Number(req.body?.initiative);
    if (!entityId || !Number.isFinite(initiative)) {
      res.status(400).json({ error: "Entité et initiative valides requis" });
      return;
    }

    const entity = await prisma.entity.findUnique({ where: { id: entityId }, select: { campaignId: true } });
    if (!entity || entity.campaignId !== campaignId) {
      res.status(404).json({ error: "Entité introuvable" });
      return;
    }

    const entry = await prisma.initiativeEntry.create({
      data: { campaignId, entityId, initiative: Math.trunc(initiative) },
    });
    emitTo(`campaign:${campaignId}`, "initiative_updated");
    res.status(201).json({ entry });
  })
);

tableRouter.post(
  "/initiative/next",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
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

    emitTo(`campaign:${campaignId}`, "initiative_updated");
    res.json({ ok: true });
  })
);

tableRouter.delete(
  "/initiative/:entryId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const entry = await prisma.initiativeEntry.findUnique({ where: { id: String(req.params.entryId) } });
    if (!entry || entry.campaignId !== campaignId) {
      res.status(404).json({ error: "Entrée d'initiative introuvable" });
      return;
    }
    await prisma.initiativeEntry.delete({ where: { id: entry.id } });
    emitTo(`campaign:${campaignId}`, "initiative_updated");
    res.json({ ok: true });
  })
);

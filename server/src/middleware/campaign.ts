import type { NextFunction, Request, Response } from "express";
import type { CampaignRole } from "@prisma/client";
import { prisma } from "../db.js";

declare global {
  namespace Express {
    interface Request {
      campaignRole?: CampaignRole;
    }
  }
}

export async function requireCampaignMember(req: Request, res: Response, next: NextFunction) {
  try {
    const campaignId = String(req.params.id || req.params.campaignId || "");
    if (!campaignId || !req.user) {
      res.status(400).json({ error: "Campagne invalide" });
      return;
    }

    const membership = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId, userId: req.user.userId } },
    });

    if (!membership) {
      res.status(403).json({ error: "Vous n'êtes pas membre de cette partie" });
      return;
    }

    req.campaignRole = membership.role;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireCampaignGm(req: Request, res: Response, next: NextFunction) {
  if (req.campaignRole !== "GM") {
    res.status(403).json({ error: "Action réservée au Maître du Jeu" });
    return;
  }
  next();
}

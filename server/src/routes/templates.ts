import { Router } from "express";
import type { EntityType, Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { emitTo } from "../socket.js";
import { ah } from "../utils/http.js";
import { isEntityType, text } from "../utils/validate.js";

export const templatesRouter = Router({ mergeParams: true });
templatesRouter.use(requireAuth, requireCampaignMember);

const FIELD_TYPES = ["number", "resource", "text", "textarea", "image", "currency", "stat", "bonuses"] as const;

type TemplateField = {
  key: string;
  label: string;
  type: (typeof FIELD_TYPES)[number];
  defaultHidden?: boolean;
  min?: number;
  max?: number;
};

function parseFields(value: unknown): TemplateField[] | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const fields: TemplateField[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) return null;
    const field = raw as Record<string, unknown>;
    const key = text(field.key, 60);
    const label = text(field.label, 100);
    const type = FIELD_TYPES.find((t) => t === field.type);
    if (!key || !label || !type) return null;

    const min =
      field.min === undefined || field.min === null || field.min === "" ? undefined : Number(field.min);
    const max =
      field.max === undefined || field.max === null || field.max === "" ? undefined : Number(field.max);
    if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max))) return null;
    if (min !== undefined && max !== undefined && min > max) return null;

    fields.push({
      key,
      label,
      type,
      defaultHidden: Boolean(field.defaultHidden),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
    });
  }
  return fields;
}

templatesRouter.get(
  "/",
  ah(async (req, res) => {
    const campaignId = String((req.params as Record<string, string>).id);
    const templates = await prisma.sheetTemplate.findMany({
      where: { campaignId },
      orderBy: { createdAt: "asc" },
    });
    res.json({ templates });
  })
);

templatesRouter.post(
  "/",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = String((req.params as Record<string, string>).id);
    const name = text(req.body?.name, 100);
    const entityType = req.body?.entityType;
    if (!name || !isEntityType(entityType)) {
      res.status(400).json({ error: "Nom et type d'entité valides requis" });
      return;
    }
    const fields = parseFields(req.body?.fields);
    if (!fields) {
      res.status(400).json({ error: "Champs de fiche invalides" });
      return;
    }

    const template = await prisma.sheetTemplate.create({
      data: {
        campaignId,
        name,
        entityType: entityType as EntityType,
        isPreset: Boolean(req.body?.isPreset),
        fields: fields as unknown as Prisma.InputJsonValue,
      },
    });
    emitTo(`campaign:${campaignId}`, "entities_changed", {});
    res.status(201).json({ template });
  })
);

templatesRouter.patch(
  "/:templateId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = String((req.params as Record<string, string>).id);
    const templateId = String(req.params.templateId);
    const existing = await prisma.sheetTemplate.findUnique({ where: { id: templateId } });
    if (!existing || existing.campaignId !== campaignId) {
      res.status(404).json({ error: "Modèle introuvable" });
      return;
    }

    const data: Record<string, unknown> = {};
    if (req.body?.name !== undefined) {
      const name = text(req.body.name, 100);
      if (!name) {
        res.status(400).json({ error: "Nom invalide" });
        return;
      }
      data.name = name;
    }
    if (req.body?.fields !== undefined) {
      const fields = parseFields(req.body.fields);
      if (!fields) {
        res.status(400).json({ error: "Champs de fiche invalides" });
        return;
      }
      data.fields = fields;
    }
    if (req.body?.isPreset !== undefined) data.isPreset = Boolean(req.body.isPreset);

    const template = await prisma.sheetTemplate.update({ where: { id: templateId }, data });
    emitTo(`campaign:${campaignId}`, "entities_changed", {});
    res.json({ template });
  })
);

templatesRouter.delete(
  "/:templateId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = String((req.params as Record<string, string>).id);
    const templateId = String(req.params.templateId);
    const existing = await prisma.sheetTemplate.findUnique({ where: { id: templateId } });
    if (!existing || existing.campaignId !== campaignId) {
      res.status(404).json({ error: "Modèle introuvable" });
      return;
    }
    await prisma.sheetTemplate.delete({ where: { id: templateId } });
    emitTo(`campaign:${campaignId}`, "entities_changed", {});
    res.json({ ok: true });
  })
);

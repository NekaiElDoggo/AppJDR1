import { Router } from "express";
import { prisma } from "../index.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";

export const templatesRouter = Router({ mergeParams: true });
templatesRouter.use(requireAuth, requireCampaignMember);

templatesRouter.get("/", async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const templates = await prisma.sheetTemplate.findMany({
    where: { campaignId },
    orderBy: { createdAt: "asc" },
  });
  res.json({ templates });
});

templatesRouter.post("/", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { name, entityType, isPreset, fields } = req.body ?? {};
  if (!name || !entityType) {
    res.status(400).json({ error: "Nom et type d'entité requis" });
    return;
  }
  const template = await prisma.sheetTemplate.create({
    data: {
      campaignId,
      name: String(name).trim(),
      entityType,
      isPreset: Boolean(isPreset),
      fields: Array.isArray(fields) ? fields : [],
    },
  });
  res.status(201).json({ template });
});

templatesRouter.patch("/:templateId", requireCampaignGm, async (req, res) => {
  const templateId = String(req.params.templateId);
  const { name, fields, isPreset } = req.body ?? {};
  const data: Record<string, unknown> = {};
  if (name !== undefined) data.name = String(name).trim();
  if (fields !== undefined) data.fields = fields;
  if (isPreset !== undefined) data.isPreset = Boolean(isPreset);

  const template = await prisma.sheetTemplate.update({ where: { id: templateId }, data });
  res.json({ template });
});

templatesRouter.delete("/:templateId", requireCampaignGm, async (req, res) => {
  await prisma.sheetTemplate.delete({ where: { id: String(req.params.templateId) } });
  res.json({ ok: true });
});

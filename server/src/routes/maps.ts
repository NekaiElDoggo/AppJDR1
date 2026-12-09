import { Router } from "express";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { emitTo } from "../socket.js";
import { ah } from "../utils/http.js";
import { isPlainObject, stringArray, text } from "../utils/validate.js";

export const mapsRouter = Router({ mergeParams: true });
mapsRouter.use(requireAuth, requireCampaignMember);

interface MapMarker {
  id: string;
  x: number;
  y: number;
  label: string;
  targetEntityId?: string;
  hiddenToPlayers?: boolean;
}

function campaignIdOf(req: Request) {
  return String(req.params.id);
}

async function findLocation(campaignId: string, locationEntityId: string) {
  const location = await prisma.entity.findUnique({
    where: { id: locationEntityId },
    select: { id: true, campaignId: true, type: true, hiddenToPlayers: true },
  });
  if (!location || location.campaignId !== campaignId || location.type !== "LOCATION") return null;
  return location;
}

function parseMarkers(value: unknown): MapMarker[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const markers: MapMarker[] = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) return null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) return null;
    markers.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : randomUUID(),
      x,
      y,
      label: text(raw.label, 60) ?? "Marqueur",
      hiddenToPlayers: Boolean(raw.hiddenToPlayers),
      ...(typeof raw.targetEntityId === "string" ? { targetEntityId: raw.targetEntityId } : {}),
    });
  }
  return markers;
}

mapsRouter.get(
  "/active",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { activeMapLocationId: true },
    });
    let locationEntityId = campaign?.activeMapLocationId ?? null;

    if (locationEntityId && req.campaignRole !== "GM") {
      const location = await findLocation(campaignId, locationEntityId);
      if (!location || location.hiddenToPlayers) locationEntityId = null;
    }
    res.json({ locationEntityId });
  })
);

mapsRouter.put(
  "/active",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const raw = req.body?.locationEntityId;
    const locationEntityId = raw == null || raw === "" ? null : String(raw);

    let hidden = false;
    if (locationEntityId) {
      const location = await findLocation(campaignId, locationEntityId);
      if (!location) {
        res.status(404).json({ error: "Lieu introuvable dans cette partie" });
        return;
      }
      hidden = location.hiddenToPlayers;
    }

    await prisma.campaign.update({ where: { id: campaignId }, data: { activeMapLocationId: locationEntityId } });

    const payload = { locationEntityId };
    if (hidden) emitTo(`campaign:${campaignId}:gm`, "active_map_changed", payload);
    else emitTo(`campaign:${campaignId}`, "active_map_changed", payload);

    res.json(payload);
  })
);

mapsRouter.get(
  "/:locationId",
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const locationEntityId = String(req.params.locationId);
    const location = await findLocation(campaignId, locationEntityId);
    if (!location || (req.campaignRole !== "GM" && location.hiddenToPlayers)) {
      res.status(404).json({ error: "Carte introuvable" });
      return;
    }

    const map = await prisma.map.findUnique({ where: { locationEntityId } });
    if (!map) {
      res.json({ map: null });
      return;
    }

    const markers = Array.isArray(map.markers) ? (map.markers as unknown as MapMarker[]) : [];
    const safeMarkers = req.campaignRole === "GM" ? markers : markers.filter((m) => !m.hiddenToPlayers);

    res.json({ map: { ...map, markers: safeMarkers } });
  })
);

mapsRouter.put(
  "/:locationId",
  requireCampaignGm,
  ah(async (req, res) => {
    const campaignId = campaignIdOf(req);
    const locationEntityId = String(req.params.locationId);
    const location = await findLocation(campaignId, locationEntityId);
    if (!location) {
      res.status(404).json({ error: "Lieu introuvable dans cette partie" });
      return;
    }

    const { imageUrl, fogOfWar, markers } = req.body ?? {};
    if (imageUrl !== undefined && (typeof imageUrl !== "string" || imageUrl.length > 2048)) {
      res.status(400).json({ error: "URL d'image invalide" });
      return;
    }
    const fog = fogOfWar === undefined ? undefined : stringArray(fogOfWar);
    if (fogOfWar !== undefined && !fog) {
      res.status(400).json({ error: "Brouillard de guerre invalide" });
      return;
    }
    const parsedMarkers = markers === undefined ? undefined : parseMarkers(markers);
    if (markers !== undefined && !parsedMarkers) {
      res.status(400).json({ error: "Marqueurs invalides" });
      return;
    }

    const map = await prisma.map.upsert({
      where: { locationEntityId },
      create: {
        locationEntityId,
        imageUrl: typeof imageUrl === "string" ? imageUrl : "",
        fogOfWar: (fog ?? []) as unknown as Prisma.InputJsonValue,
        markers: (parsedMarkers ?? []) as unknown as Prisma.InputJsonValue,
      },
      update: {
        ...(imageUrl !== undefined ? { imageUrl } : {}),
        ...(fog !== undefined ? { fogOfWar: fog as unknown as Prisma.InputJsonValue } : {}),
        ...(parsedMarkers !== undefined ? { markers: parsedMarkers as unknown as Prisma.InputJsonValue } : {}),
      },
    });

    emitTo(`campaign:${campaignId}`, "map_updated", { locationEntityId });
    res.json({ map });
  })
);

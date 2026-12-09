import { Router } from "express";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";
import { emitTo } from "../socket.js";
import { ah } from "../utils/http.js";
import {
  clampGridSize,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  normalizeFog,
  normalizeTiles,
} from "../utils/mapGrid.js";
import { isPlainObject, text } from "../utils/validate.js";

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

function parseGridInput(value: unknown): number | null {
  const size = Number(value);
  return Number.isFinite(size) ? Math.trunc(size) : null;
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

    if (req.campaignRole === "GM") {
      res.json({ map: { ...map, markers } });
      return;
    }

    // Le brouillard est une vraie frontière pour les cases et les marqueurs :
    // un joueur ne reçoit que ce qui est déjà révélé.
    const cols = map.cols || DEFAULT_COLS;
    const rows = map.rows || DEFAULT_ROWS;
    const revealed = new Set(Array.isArray(map.fogOfWar) ? (map.fogOfWar as string[]) : []);
    const cellOf = (marker: MapMarker) => {
      const col = Math.min(cols - 1, Math.max(0, Math.floor((marker.x / 100) * cols)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor((marker.y / 100) * rows)));
      return `${row}-${col}`;
    };
    const visibleMarkers = markers.filter((m) => !m.hiddenToPlayers && revealed.has(cellOf(m)));
    const tiles = isPlainObject(map.tiles)
      ? Object.fromEntries(
          Object.entries(map.tiles as Record<string, string>).filter(([key]) => revealed.has(key))
        )
      : {};

    res.json({ map: { ...map, markers: visibleMarkers, tiles } });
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

    const existing = await prisma.map.findUnique({ where: { locationEntityId } });
    const body = isPlainObject(req.body) ? req.body : {};

    if (body.cols !== undefined && parseGridInput(body.cols) === null) {
      res.status(400).json({ error: "Nombre de colonnes invalide" });
      return;
    }
    if (body.rows !== undefined && parseGridInput(body.rows) === null) {
      res.status(400).json({ error: "Nombre de lignes invalide" });
      return;
    }
    const cols = body.cols === undefined ? (existing?.cols ?? DEFAULT_COLS) : clampGridSize(body.cols, existing?.cols ?? DEFAULT_COLS);
    const rows = body.rows === undefined ? (existing?.rows ?? DEFAULT_ROWS) : clampGridSize(body.rows, existing?.rows ?? DEFAULT_ROWS);

    let fog = normalizeFog(body.fogOfWar === undefined ? (existing?.fogOfWar ?? []) : body.fogOfWar, cols, rows);
    if (!fog) {
      if (body.fogOfWar !== undefined) {
        res.status(400).json({ error: "Brouillard de guerre invalide" });
        return;
      }
      fog = [];
    }

    let tiles = normalizeTiles(body.tiles === undefined ? (existing?.tiles ?? {}) : body.tiles, cols, rows);
    if (!tiles) {
      if (body.tiles !== undefined) {
        res.status(400).json({ error: "Cases de carte invalides" });
        return;
      }
      tiles = {};
    }

    if (body.imageUrl !== undefined && body.imageUrl !== null) {
      if (typeof body.imageUrl !== "string" || body.imageUrl.length > 2048) {
        res.status(400).json({ error: "URL d'image invalide" });
        return;
      }
    }
    const imageUrl =
      body.imageUrl === undefined
        ? (existing?.imageUrl ?? "")
        : body.imageUrl === null
          ? ""
          : String(body.imageUrl);

    let markers = body.markers === undefined ? (existing?.markers ?? []) : parseMarkers(body.markers);
    if (!markers) {
      if (body.markers !== undefined) {
        res.status(400).json({ error: "Marqueurs invalides" });
        return;
      }
      markers = [];
    }

    const map = await prisma.map.upsert({
      where: { locationEntityId },
      create: {
        locationEntityId,
        imageUrl,
        cols,
        rows,
        fogOfWar: fog as Prisma.InputJsonValue,
        markers: markers as unknown as Prisma.InputJsonValue,
        tiles: tiles as Prisma.InputJsonValue,
      },
      update: {
        imageUrl,
        cols,
        rows,
        fogOfWar: fog as Prisma.InputJsonValue,
        markers: markers as unknown as Prisma.InputJsonValue,
        tiles: tiles as Prisma.InputJsonValue,
      },
    });

    emitTo(`campaign:${campaignId}`, "map_updated", { locationEntityId });
    res.json({ map });
  })
);

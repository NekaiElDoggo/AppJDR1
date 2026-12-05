import { Router } from "express";
import { io, prisma } from "../index.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCampaignGm, requireCampaignMember } from "../middleware/campaign.js";

export const mapsRouter = Router({ mergeParams: true });
mapsRouter.use(requireAuth, requireCampaignMember);

const activeMapByCampaign = new Map<string, string>();

mapsRouter.get("/active", (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  res.json({ locationEntityId: activeMapByCampaign.get(campaignId) ?? null });
});

mapsRouter.put("/active", requireCampaignGm, (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const { locationEntityId } = req.body ?? {};
  if (locationEntityId) {
    activeMapByCampaign.set(campaignId, String(locationEntityId));
  }
  io.to(`campaign:${campaignId}`).emit("active_map_changed", { locationEntityId: locationEntityId ?? null });
  res.json({ locationEntityId: locationEntityId ?? null });
});

interface MapMarker {
  id: string;
  x: number;
  y: number;
  label: string;
  targetEntityId?: string;
  hiddenToPlayers?: boolean;
}

mapsRouter.get("/:locationId", async (req, res) => {
  const locationEntityId = String(req.params.locationId);
  const map = await prisma.map.findUnique({ where: { locationEntityId } });
  if (!map) {
    res.json({ map: null });
    return;
  }

  const markers = Array.isArray(map.markers) ? (map.markers as unknown as MapMarker[]) : [];
  const safeMarkers = req.campaignRole === "GM" ? markers : markers.filter((m) => !m.hiddenToPlayers);

  res.json({ map: { ...map, markers: safeMarkers } });
});

mapsRouter.put("/:locationId", requireCampaignGm, async (req, res) => {
  const campaignId = String((req.params as Record<string, string>).id);
  const locationEntityId = String(req.params.locationId);
  const { imageUrl, fogOfWar, markers } = req.body ?? {};

  const map = await prisma.map.upsert({
    where: { locationEntityId },
    create: {
      locationEntityId,
      imageUrl: String(imageUrl ?? ""),
      fogOfWar: fogOfWar ?? [],
      markers: markers ?? [],
    },
    update: {
      ...(imageUrl !== undefined ? { imageUrl: String(imageUrl) } : {}),
      ...(fogOfWar !== undefined ? { fogOfWar } : {}),
      ...(markers !== undefined ? { markers } : {}),
    },
  });

  io.to(`campaign:${campaignId}`).emit("map_updated", { locationEntityId });
  res.json({ map });
});

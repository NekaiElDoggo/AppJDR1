import { io } from "socket.io-client";

/** Une seule connexion temps réel pour toute l'application. */
export const socket = io({ withCredentials: true, autoConnect: false });

const joined = new Map<string, number>();

export function joinCampaign(campaignId: string) {
  socket.connect();
  socket.emit("join_campaign", campaignId);
  joined.set(campaignId, (joined.get(campaignId) ?? 0) + 1);
}

export function leaveCampaign(campaignId: string) {
  const remaining = (joined.get(campaignId) ?? 1) - 1;
  if (remaining > 0) {
    joined.set(campaignId, remaining);
    return;
  }
  joined.delete(campaignId);
  socket.emit("leave_campaign", campaignId);
}

// Après une coupure, on rejoint les campagnes encore affichées.
socket.io.on("reconnect", () => {
  for (const campaignId of joined.keys()) socket.emit("join_campaign", campaignId);
});

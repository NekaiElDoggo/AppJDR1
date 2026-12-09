import type { Server } from "socket.io";

let server: Server | null = null;

export function setIo(instance: Server) {
  server = instance;
}

export function getIo(): Server {
  if (!server) throw new Error("Socket.io n'est pas initialisé");
  return server;
}

export function emitTo(room: string, event: string, payload?: unknown) {
  server?.to(room).emit(event, payload);
}

/** Met à jour les rooms d'un utilisateur après un changement d'adhésion ou de rôle. */
export async function syncMemberRooms(campaignId: string, userId: string, role: "GM" | "PLAYER" | null) {
  if (!server) return;
  const sockets = await server.in(`user:${userId}`).fetchSockets();
  for (const socket of sockets) {
    if (role) {
      socket.join(`campaign:${campaignId}`);
      if (role === "GM") socket.join(`campaign:${campaignId}:gm`);
      else socket.leave(`campaign:${campaignId}:gm`);
    } else {
      socket.leave(`campaign:${campaignId}`);
      socket.leave(`campaign:${campaignId}:gm`);
    }
  }
}

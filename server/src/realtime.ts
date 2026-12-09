import "dotenv/config";
import { createServer } from "node:http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { app } from "./app.js";
import { prisma } from "./db.js";
import { JWT_SECRET, type AuthPayload } from "./middleware/auth.js";
import { setIo } from "./socket.js";

const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";

export const httpServer = createServer(app);
export const io = new Server(httpServer, {
  cors: {
    origin: clientUrl,
    credentials: true,
  },
});
setIo(io);

io.on("connection", (socket) => {
  const cookieHeader = socket.handshake.headers.cookie || "";
  const tokenMatch = cookieHeader.match(/(?:^|;\s*)token=([^;]+)/);
  let userId: string | null = null;

  if (tokenMatch) {
    try {
      const decoded = jwt.verify(decodeURIComponent(tokenMatch[1]), JWT_SECRET) as unknown as AuthPayload;
      userId = decoded.userId;
      socket.join(`user:${userId}`);
    } catch {
      // Jeton invalide : le socket reste non authentifié.
    }
  }

  socket.on("join_campaign", async (rawCampaignId: unknown) => {
    try {
      if (!userId || typeof rawCampaignId !== "string" || !rawCampaignId) return;
      const member = await prisma.campaignMember.findUnique({
        where: { campaignId_userId: { campaignId: rawCampaignId, userId } },
      });
      if (!member) return;
      await socket.join(`campaign:${rawCampaignId}`);
      if (member.role === "GM") await socket.join(`campaign:${rawCampaignId}:gm`);
    } catch (err) {
      console.error("join_campaign", err);
    }
  });

  socket.on("leave_campaign", (rawCampaignId: unknown) => {
    if (typeof rawCampaignId !== "string" || !rawCampaignId) return;
    socket.leave(`campaign:${rawCampaignId}`);
    socket.leave(`campaign:${rawCampaignId}:gm`);
  });

  socket.on("chat_message", async (rawPayload: unknown) => {
    try {
      const payload = rawPayload as { campaignId?: unknown; content?: unknown; recipientId?: unknown };
      if (!userId || typeof payload?.campaignId !== "string" || typeof payload?.content !== "string") return;
      const content = payload.content.trim().slice(0, 4000);
      if (!content) return;

      const member = await prisma.campaignMember.findUnique({
        where: { campaignId_userId: { campaignId: payload.campaignId, userId } },
      });
      if (!member) return;

      const recipientId = typeof payload.recipientId === "string" && payload.recipientId ? payload.recipientId : null;
      if (recipientId) {
        if (recipientId === userId) return;
        const recipient = await prisma.campaignMember.findUnique({
          where: { campaignId_userId: { campaignId: payload.campaignId, userId: recipientId } },
        });
        if (!recipient) return;
      }

      const msg = await prisma.chatMessage.create({
        data: {
          campaignId: payload.campaignId,
          senderId: userId,
          recipientId,
          content,
        },
        include: {
          sender: { select: { id: true, username: true } },
          recipient: { select: { id: true, username: true } },
        },
      });

      if (msg.recipientId) {
        io.to(`user:${msg.recipientId}`).to(`user:${userId}`).emit("chat_message", msg);
      } else {
        io.to(`campaign:${payload.campaignId}`).emit("chat_message", msg);
      }
    } catch (err) {
      console.error("chat_message", err);
    }
  });
});

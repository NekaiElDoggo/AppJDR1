import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import cookieParser from "cookie-parser";
import { PrismaClient } from "@prisma/client";
import jwt from "jsonwebtoken";
import { authRouter } from "./routes/auth.js";
import { adminRouter } from "./routes/admin.js";
import { campaignsRouter } from "./routes/campaigns.js";
import { templatesRouter } from "./routes/templates.js";
import { entitiesRouter } from "./routes/entities.js";
import { tableRouter } from "./routes/table.js";
import { mapsRouter } from "./routes/maps.js";
import type { AuthPayload } from "./middleware/auth.js";

export const prisma = new PrismaClient();

const app = express();
const httpServer = createServer(app);
const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";

export const io = new Server(httpServer, {
  cors: {
    origin: clientUrl,
    credentials: true,
  },
});

app.use(cors({ origin: clientUrl, credentials: true }));
app.use(express.json());
app.use(cookieParser());

app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/campaigns", campaignsRouter);
app.use("/api/campaigns/:id/templates", templatesRouter);
app.use("/api/campaigns/:id/entities", entitiesRouter);
app.use("/api/campaigns/:id/maps", mapsRouter);
app.use("/api/campaigns/:id", tableRouter);

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", db: "connected" });
  } catch (err) {
    res.status(503).json({ status: "error", db: "disconnected" });
  }
});

io.on("connection", (socket) => {
  const cookieHeader = socket.handshake.headers.cookie || "";
  const tokenMatch = cookieHeader.match(/(?:^|;\s*)token=([^;]+)/);
  let userId: string | null = null;

  if (tokenMatch) {
    try {
      const decoded = jwt.verify(
        decodeURIComponent(tokenMatch[1]),
        process.env.JWT_SECRET || "dev_secret_change_in_production"
      ) as AuthPayload;
      userId = decoded.userId;
      socket.join(`user:${userId}`);
    } catch {
      // Token invalide : le socket reste non authentifié
    }
  }

  socket.on("join_campaign", async (campaignId: string) => {
    if (!userId || !campaignId) return;
    const member = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId, userId } },
    });
    if (!member) return;
    socket.join(`campaign:${campaignId}`);
    if (member.role === "GM") {
      socket.join(`campaign:${campaignId}:gm`);
    }
  });

  socket.on("chat_message", async (payload: { campaignId: string; content: string; recipientId?: string }) => {
    if (!userId || !payload?.campaignId || !payload?.content?.trim()) return;
    const member = await prisma.campaignMember.findUnique({
      where: { campaignId_userId: { campaignId: payload.campaignId, userId } },
    });
    if (!member) return;

    const msg = await prisma.chatMessage.create({
      data: {
        campaignId: payload.campaignId,
        senderId: userId,
        recipientId: payload.recipientId || null,
        content: payload.content.trim(),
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
  });

  socket.on("disconnect", () => {});
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

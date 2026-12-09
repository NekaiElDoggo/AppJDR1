import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import type { NextFunction, Request, Response } from "express";
import { authRouter } from "./routes/auth.js";
import { adminRouter } from "./routes/admin.js";
import { campaignsRouter } from "./routes/campaigns.js";
import { templatesRouter } from "./routes/templates.js";
import { entitiesRouter } from "./routes/entities.js";
import { tableRouter } from "./routes/table.js";
import { mapsRouter } from "./routes/maps.js";
import { prisma } from "./db.js";

const clientUrl = process.env.CLIENT_URL || "http://localhost:5173";

export const app = express();
app.use(cors({ origin: clientUrl, credentials: true }));
app.use(express.json({ limit: "1mb" }));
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
  } catch {
    res.status(503).json({ status: "error", db: "disconnected" });
  }
});

// Toute route /api inconnue reste une erreur JSON, même en production.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Route introuvable" });
});

// En production, Express sert le build Vite (même origine, cookies et socket.io inclus).
if (process.env.NODE_ENV === "production") {
  const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      res.status(409).json({ error: "Cette valeur est déjà utilisée" });
      return;
    }
    if (err.code === "P2025") {
      res.status(404).json({ error: "Ressource introuvable" });
      return;
    }
    if (err.code === "P2003") {
      res.status(400).json({ error: "Référence invalide" });
      return;
    }
  }
  if (err instanceof Prisma.PrismaClientValidationError) {
    res.status(400).json({ error: "Données invalides" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Erreur interne" });
});

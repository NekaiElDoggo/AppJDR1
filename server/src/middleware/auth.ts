import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { GlobalRole } from "@prisma/client";
import { prisma } from "../db.js";

export interface AuthPayload {
  userId: string;
  role: GlobalRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export const JWT_SECRET: string = (() => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET manquant : définissez-le dans server/.env");
  return secret;
})();

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.token;
  if (!token) {
    res.status(401).json({ error: "Authentification requise" });
    return;
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: "Session invalide ou expirée" });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: "Authentification requise" });
    return;
  }
  // Le rôle du jeton peut être périmé : on vérifie la base à chaque appel.
  prisma.user
    .findUnique({ where: { id: req.user.userId }, select: { role: true } })
    .then((user) => {
      if (user?.role !== "ADMIN") {
        res.status(403).json({ error: "Accès réservé aux administrateurs" });
        return;
      }
      next();
    })
    .catch(next);
}

import { Router } from "express";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { ah } from "../utils/http.js";
import { isEmail, isPrismaCode, isUsername, text } from "../utils/validate.js";

export const authRouter = Router();

const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const userSelect = {
  id: true,
  email: true,
  username: true,
  avatarUrl: true,
  role: true,
  preferences: true,
  createdAt: true,
};

const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30 });

/** Le premier inscrit devient ADMIN, sans course entre deux inscriptions simultanées. */
async function createUserOnce(email: string, username: string, passwordHash: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const count = await tx.user.count();
          return tx.user.create({
            data: {
              email,
              username,
              passwordHash,
              role: count === 0 ? "ADMIN" : "USER",
            },
            select: userSelect,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (err) {
      if (attempt === 0 && isPrismaCode(err, "P2034")) continue;
      throw err;
    }
  }
  throw new Error("Création du compte impossible");
}

authRouter.post(
  "/register",
  authLimit,
  ah(async (req, res) => {
    const email = text(req.body?.email, 254)?.toLowerCase() ?? null;
    const username = text(req.body?.username, 32);
    const password = typeof req.body?.password === "string" ? req.body.password : null;

    if (
      !email ||
      !isEmail(email) ||
      !username ||
      !isUsername(username) ||
      !password ||
      password.length < 6 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      res.status(400).json({ error: "Email, pseudo (2-32 car.) et mot de passe (6+ car.) valides requis" });
      return;
    }

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { username: { equals: username, mode: "insensitive" } }],
      },
    });
    if (existing) {
      res.status(409).json({ error: "Email ou pseudo déjà utilisé" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    let user;
    try {
      user = await createUserOnce(email, username, passwordHash);
    } catch (err) {
      if (isPrismaCode(err, "P2002")) {
        res.status(409).json({ error: "Email ou pseudo déjà utilisé" });
        return;
      }
      throw err;
    }

    const token = signToken({ userId: user.id, role: user.role });
    res.cookie("token", token, COOKIE_OPTS).status(201).json({ user });
  })
);

authRouter.post(
  "/login",
  authLimit,
  ah(async (req, res) => {
    const identifier = text(req.body?.email, 254);
    const password = typeof req.body?.password === "string" ? req.body.password : null;
    if (!identifier || !password) {
      res.status(400).json({ error: "Identifiants requis" });
      return;
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: identifier.toLowerCase() }, { username: { equals: identifier, mode: "insensitive" } }],
      },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ error: "Email/pseudo ou mot de passe incorrect" });
      return;
    }

    const token = signToken({ userId: user.id, role: user.role });
    const { passwordHash: _, ...safeUser } = user;
    res.cookie("token", token, COOKIE_OPTS).json({ user: safeUser });
  })
);

authRouter.post("/logout", (_req, res) => {
  res.clearCookie("token").json({ ok: true });
});

authRouter.get(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: userSelect,
    });
    if (!user) {
      res.status(404).json({ error: "Utilisateur introuvable" });
      return;
    }
    res.json({ user });
  })
);

authRouter.patch(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    const { username, avatarUrl, preferences, currentPassword, newPassword } = req.body ?? {};
    const data: Record<string, unknown> = {};

    if (username !== undefined) {
      const cleanUsername = text(username, 32);
      if (!cleanUsername || !isUsername(cleanUsername)) {
        res.status(400).json({ error: "Pseudo invalide (2-32 caractères)" });
        return;
      }
      const duplicate = await prisma.user.findFirst({
        where: {
          username: { equals: cleanUsername, mode: "insensitive" },
          NOT: { id: req.user!.userId },
        },
      });
      if (duplicate) {
        res.status(409).json({ error: "Pseudo déjà utilisé" });
        return;
      }
      data.username = cleanUsername;
    }

    if (avatarUrl !== undefined) {
      if (avatarUrl === null || avatarUrl === "") {
        data.avatarUrl = null;
      } else {
        const cleanUrl = typeof avatarUrl === "string" ? text(avatarUrl, 2048) : null;
        if (!cleanUrl) {
          res.status(400).json({ error: "URL d'avatar invalide" });
          return;
        }
        data.avatarUrl = cleanUrl;
      }
    }

    if (preferences !== undefined) {
      if (typeof preferences !== "object" || preferences === null || Array.isArray(preferences)) {
        res.status(400).json({ error: "Préférences invalides" });
        return;
      }
      data.preferences = preferences;
    }

    if (newPassword !== undefined && newPassword !== "") {
      if (typeof newPassword !== "string" || newPassword.length < 6 || Buffer.byteLength(newPassword, "utf8") > 72) {
        res.status(400).json({ error: "Le nouveau mot de passe doit faire entre 6 et 72 octets" });
        return;
      }
      const existing = await prisma.user.findUnique({ where: { id: req.user!.userId } });
      if (
        !existing ||
        typeof currentPassword !== "string" ||
        !(await bcrypt.compare(currentPassword, existing.passwordHash))
      ) {
        res.status(400).json({ error: "Mot de passe actuel incorrect" });
        return;
      }
      data.passwordHash = await bcrypt.hash(newPassword, 10);
    }

    try {
      const user = await prisma.user.update({
        where: { id: req.user!.userId },
        data,
        select: userSelect,
      });
      res.json({ user });
    } catch (err) {
      if (isPrismaCode(err, "P2002")) {
        res.status(409).json({ error: "Pseudo déjà utilisé" });
        return;
      }
      throw err;
    }
  })
);

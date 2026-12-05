import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../index.js";
import { requireAuth, signToken } from "../middleware/auth.js";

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

authRouter.post("/register", async (req, res) => {
  const { email, username, password } = req.body ?? {};
  if (!email || !username || !password || String(password).length < 6) {
    res.status(400).json({ error: "Email, pseudo et mot de passe (6+ car.) requis" });
    return;
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
  });
  if (existing) {
    res.status(409).json({ error: "Email ou pseudo déjà utilisé" });
    return;
  }

  // Le premier utilisateur inscrit devient ADMIN pour faciliter le bootstrap.
  const userCount = await prisma.user.count();
  const passwordHash = await bcrypt.hash(String(password), 10);

  const user = await prisma.user.create({
    data: {
      email: String(email).trim().toLowerCase(),
      username: String(username).trim(),
      passwordHash,
      role: userCount === 0 ? "ADMIN" : "USER",
    },
    select: userSelect,
  });

  const token = signToken({ userId: user.id, role: user.role });
  res.cookie("token", token, COOKIE_OPTS).status(201).json({ user });
});

authRouter.post("/login", async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || !password) {
    res.status(400).json({ error: "Identifiants requis" });
    return;
  }

  const identifier = String(email).trim();
  const user = await prisma.user.findFirst({
    where: { OR: [{ email: identifier.toLowerCase() }, { username: identifier }] },
  });

  if (!user || !(await bcrypt.compare(String(password), user.passwordHash))) {
    res.status(401).json({ error: "Email/pseudo ou mot de passe incorrect" });
    return;
  }

  const token = signToken({ userId: user.id, role: user.role });
  const { passwordHash: _, ...safeUser } = user;
  res.cookie("token", token, COOKIE_OPTS).json({ user: safeUser });
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie("token").json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: userSelect,
  });
  if (!user) {
    res.status(404).json({ error: "Utilisateur introuvable" });
    return;
  }
  res.json({ user });
});

authRouter.patch("/me", requireAuth, async (req, res) => {
  const { username, avatarUrl, preferences, currentPassword, newPassword } = req.body ?? {};
  const data: Record<string, unknown> = {};

  if (username !== undefined) data.username = String(username).trim();
  if (avatarUrl !== undefined) data.avatarUrl = avatarUrl ? String(avatarUrl).trim() : null;
  if (preferences !== undefined && typeof preferences === "object") data.preferences = preferences;

  if (newPassword) {
    if (String(newPassword).length < 6) {
      res.status(400).json({ error: "Le nouveau mot de passe doit faire au moins 6 caractères" });
      return;
    }
    const existing = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!existing || !currentPassword || !(await bcrypt.compare(String(currentPassword), existing.passwordHash))) {
      res.status(400).json({ error: "Mot de passe actuel incorrect" });
      return;
    }
    data.passwordHash = await bcrypt.hash(String(newPassword), 10);
  }

  try {
    const user = await prisma.user.update({
      where: { id: req.user!.userId },
      data,
      select: userSelect,
    });
    res.json({ user });
  } catch {
    res.status(409).json({ error: "Pseudo déjà utilisé" });
  }
});

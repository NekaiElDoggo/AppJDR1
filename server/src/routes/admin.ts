import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { ah } from "../utils/http.js";

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

adminRouter.get(
  "/users",
  ah(async (_req, res) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        username: true,
        avatarUrl: true,
        role: true,
        createdAt: true,
        _count: { select: { memberships: true, ownedCampaigns: true } },
      },
    });
    res.json({ users });
  })
);

adminRouter.patch(
  "/users/:id/role",
  ah(async (req, res) => {
    const id = String(req.params.id);
    const { role } = req.body ?? {};
    if (role !== "USER" && role !== "ADMIN") {
      res.status(400).json({ error: "Rôle invalide" });
      return;
    }
    if (id === req.user!.userId && role !== "ADMIN") {
      res.status(400).json({ error: "Impossible de retirer votre propre rôle admin" });
      return;
    }

    const user = await prisma.user.update({
      where: { id },
      data: { role },
      select: { id: true, email: true, username: true, role: true },
    });
    res.json({ user });
  })
);

adminRouter.delete(
  "/users/:id",
  ah(async (req, res) => {
    const id = String(req.params.id);
    if (id === req.user!.userId) {
      res.status(400).json({ error: "Impossible de supprimer votre propre compte" });
      return;
    }
    await prisma.user.delete({ where: { id } });
    res.json({ ok: true });
  })
);

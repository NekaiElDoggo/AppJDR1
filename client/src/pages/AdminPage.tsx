import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";

interface AdminUser {
  id: string;
  email: string;
  username: string;
  role: "USER" | "ADMIN";
  createdAt: string;
  _count: { memberships: number; ownedCampaigns: number };
}

export default function AdminPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState("");

  const loadUsers = async () => {
    const res = await fetch("/api/admin/users");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Erreur");
      return;
    }
    setUsers(data.users);
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const toggleRole = async (u: AdminUser) => {
    const nextRole = u.role === "ADMIN" ? "USER" : "ADMIN";
    const res = await fetch(`/api/admin/users/${u.id}/role`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    if (res.ok) loadUsers();
  };

  const deleteUser = async (u: AdminUser) => {
    const campaigns = u._count.ownedCampaigns;
    const detail =
      campaigns > 0
        ? ` Ses ${campaigns} partie(s) et tout leur contenu seront aussi supprimés.`
        : "";
    if (!window.confirm(`Supprimer définitivement le compte de ${u.username} ?${detail}`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    if (res.ok) loadUsers();
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-4xl">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-amber-400">
          <ArrowLeft className="h-4 w-4" />
          Retour au tableau de bord
        </Link>
        <h1 className="mt-4 text-2xl font-bold">Administration</h1>

        {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}

        <div className="mt-6 overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Pseudo</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Rôle</th>
                <th className="px-4 py-3">Parties</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-medium">{u.username}</td>
                  <td className="px-4 py-3 text-slate-400">{u.email}</td>
                  <td className="px-4 py-3">
                    <button
                      disabled={u.id === currentUser?.id}
                      onClick={() => toggleRole(u)}
                      className="rounded px-2 py-0.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-50"
                    >
                      {u.role}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{u._count.memberships}</td>
                  <td className="px-4 py-3 text-right">
                    {u.id !== currentUser?.id && (
                      <button
                        onClick={() => deleteUser(u)}
                        className="text-slate-400 hover:text-rose-400"
                        title="Supprimer"
                      >
                        <Trash2 className="h-4 w-4 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

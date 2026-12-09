import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export default function AccountPage() {
  const { user, refreshUser } = useAuth();
  const [username, setUsername] = useState(user?.username ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage("");
    setError("");
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username,
        avatarUrl: avatarUrl || null,
        ...(newPassword ? { currentPassword, newPassword } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Erreur lors de la mise à jour");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setMessage("Profil mis à jour.");
    await refreshUser();
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-lg">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-amber-400">
          <ArrowLeft className="h-4 w-4" />
          Retour au tableau de bord
        </Link>
        <h1 className="mt-4 text-2xl font-bold">Mon Compte</h1>
        <p className="text-xs text-slate-400 mt-1">{user?.email}</p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-6">
          <div>
            <label htmlFor="account-username" className="block text-xs font-medium text-slate-300">Pseudo</label>
            <input
              id="account-username"
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="account-avatar" className="block text-xs font-medium text-slate-300">URL de l'avatar</label>
            <input
              id="account-avatar"
              type="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="border-t border-slate-800 pt-4">
            <p className="text-xs font-semibold text-slate-400 mb-3">Changer de mot de passe (optionnel)</p>
            <div className="space-y-3">
              <input
                id="account-current-password"
                type="password"
                placeholder="Mot de passe actuel"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                id="account-new-password"
                type="password"
                placeholder="Nouveau mot de passe (6+ car.)"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {error && <p className="text-sm text-rose-400">{error}</p>}
          {message && <p className="text-sm text-emerald-400">{message}</p>}

          <button
            type="submit"
            className="w-full rounded-lg bg-amber-500 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
          >
            Enregistrer
          </button>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Shield, User as UserIcon, LogOut, Plus, Upload, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";

interface CampaignSummary {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  myRole: "GM" | "PLAYER";
  _count: { members: number; entities: number };
}

export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);

  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [error, setError] = useState("");

  const loadCampaigns = async () => {
    const res = await fetch("/api/campaigns");
    if (res.ok) {
      const data = await res.json();
      setCampaigns(data.campaigns);
    }
  };

  useEffect(() => {
    loadCampaigns();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, coverUrl: coverUrl || null }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Erreur");
      return;
    }
    setShowCreate(false);
    setName("");
    setDescription("");
    setCoverUrl("");
    navigate(`/campaigns/${data.campaign.id}`);
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await fetch("/api/campaigns/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(json),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import échoué");
      navigate(`/campaigns/${data.campaign.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fichier JSON invalide");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 px-6 py-4 flex items-center justify-between">
        <Link to="/" className="text-xl font-bold text-amber-400">
          AppJDR1
        </Link>
        <div className="flex items-center gap-3">
          {user?.role === "ADMIN" && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium hover:border-amber-400"
            >
              <Shield className="h-3.5 w-3.5 text-amber-400" />
              Admin
            </Link>
          )}
          <Link
            to="/account"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium hover:border-amber-400"
          >
            <UserIcon className="h-3.5 w-3.5" />
            {user?.username}
          </Link>
          <button
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-400 hover:text-rose-400"
          >
            <LogOut className="h-3.5 w-3.5" />
            Déconnexion
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Mes Campagnes</h1>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={handleImport} />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium hover:border-amber-400"
            >
              <Upload className="h-4 w-4" />
              Importer JSON
            </button>
            <button
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
              Nouvelle partie
            </button>
          </div>
        </div>

        {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}

        {showCreate && (
          <form onSubmit={handleCreate} className="mt-6 space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="text-lg font-semibold">Créer une partie</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-300">Nom de la partie</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300">Image de couverture (URL)</label>
                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300">Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-700 px-4 py-1.5 text-sm"
              >
                Annuler
              </button>
              <button type="submit" className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-slate-950">
                Créer
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {campaigns.map((c) => (
            <Link
              key={c.id}
              to={`/campaigns/${c.id}`}
              className="group overflow-hidden rounded-xl border border-slate-800 bg-slate-900 hover:border-amber-400/70 transition"
            >
              {c.coverUrl ? (
                <img src={c.coverUrl} alt={c.name} className="h-32 w-full object-cover" />
              ) : (
                <div className="h-32 w-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center text-slate-600 text-xs">
                  Aucune couverture
                </div>
              )}
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-semibold group-hover:text-amber-400 truncate">{c.name}</h2>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                      c.myRole === "GM" ? "bg-amber-500/20 text-amber-300" : "bg-sky-500/20 text-sky-300"
                    }`}
                  >
                    {c.myRole === "GM" ? "MJ" : "Joueur"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400 line-clamp-2">{c.description || "Aucune description."}</p>
                <div className="mt-3 flex items-center gap-1 text-xs text-slate-500">
                  <Users className="h-3.5 w-3.5" />
                  {c._count.members} membre(s)
                </div>
              </div>
            </Link>
          ))}
        </div>

        {campaigns.length === 0 && !showCreate && (
          <p className="mt-8 text-center text-sm text-slate-500">
            Vous ne participez à aucune partie pour le moment. Créez-en une ou demandez à un MJ de vous ajouter.
          </p>
        )}
      </main>
    </div>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Trash2, UserPlus } from "lucide-react";
import EntitiesTab from "../components/EntitiesTab";
import TemplatesTab from "../components/TemplatesTab";
import ArticlesTab from "../components/ArticlesTab";
import MapsTab from "../components/MapsTab";
import TableSidebar from "../components/TableSidebar";

interface Member {
  userId: string;
  role: "GM" | "PLAYER";
  user: { id: string; username: string; email: string; avatarUrl: string | null };
}

interface CampaignDetail {
  id: string;
  name: string;
  description: string;
  coverUrl: string | null;
  members: Member[];
}

export default function CampaignHubPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [myRole, setMyRole] = useState<"GM" | "PLAYER">("PLAYER");
  const [activeTab, setActiveTab] = useState<"entities" | "articles" | "maps" | "templates" | "settings">("entities");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [inviteIdentifier, setInviteIdentifier] = useState("");
  const [inviteRole, setInviteRole] = useState<"PLAYER" | "GM">("PLAYER");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = async () => {
    const res = await fetch(`/api/campaigns/${id}`);
    if (!res.ok) {
      navigate("/");
      return;
    }
    const data = await res.json();
    setCampaign(data.campaign);
    setMyRole(data.myRole);
    setName(data.campaign.name);
    setDescription(data.campaign.description);
    setCoverUrl(data.campaign.coverUrl ?? "");
  };

  useEffect(() => {
    load();
  }, [id]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    const res = await fetch(`/api/campaigns/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, coverUrl: coverUrl || null }),
    });
    if (!res.ok) {
      setError("Erreur lors de la sauvegarde");
      return;
    }
    setMessage("Paramètres enregistrés.");
    load();
  };

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch(`/api/campaigns/${id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: inviteIdentifier, role: inviteRole }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Impossible d'ajouter le membre");
      return;
    }
    setInviteIdentifier("");
    load();
  };

  const handleRemoveMember = async (userId: string) => {
    if (!window.confirm("Retirer ce membre de la partie ?")) return;
    await fetch(`/api/campaigns/${id}/members/${userId}`, { method: "DELETE" });
    load();
  };

  const handleExport = async () => {
    const res = await fetch(`/api/campaigns/${id}/export`);
    if (!res.ok) return;
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `campaign-${campaign?.name.replace(/[^a-z0-9-_]/gi, "_")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!campaign) {
    return <div className="min-h-screen flex items-center justify-center text-slate-400">Chargement...</div>;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-amber-400">
              <ArrowLeft className="h-4 w-4" />
              Tableau de bord
            </Link>
            <h1 className="mt-2 text-2xl font-bold text-amber-400">{campaign.name}</h1>
          </div>
          {myRole === "GM" && (
            <button
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium hover:border-amber-400"
            >
              <Download className="h-3.5 w-3.5" />
              Exporter JSON
            </button>
          )}
        </div>

        {error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
        {message && <p className="mt-4 text-sm text-emerald-400">{message}</p>}

        <div className="mt-6 flex gap-2 border-b border-slate-800 pb-2">
          {(
            [
              ["entities", "Fiches & Entités"],
              ["articles", "Articles & Journaux"],
              ["maps", "Cartes"],
              ["templates", "Modèles de fiches"],
              ["settings", "Paramètres & Membres"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                activeTab === key ? "bg-amber-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-6 xl:grid-cols-4">
          <div className="xl:col-span-3">
            {activeTab === "entities" && id && <EntitiesTab campaignId={id} isGm={myRole === "GM"} />}
            {activeTab === "articles" && id && <ArticlesTab campaignId={id} isGm={myRole === "GM"} />}
            {activeTab === "maps" && id && <MapsTab campaignId={id} isGm={myRole === "GM"} />}
            {activeTab === "templates" && id && <TemplatesTab campaignId={id} isGm={myRole === "GM"} />}
            {activeTab === "settings" && (
              <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="text-lg font-semibold mb-4">Paramètres de la partie</h2>
            <form onSubmit={handleSaveSettings} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400">Nom</label>
                <input
                  disabled={myRole !== "GM"}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Couverture (URL)</label>
                <input
                  disabled={myRole !== "GM"}
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400">Description</label>
                <textarea
                  rows={3}
                  disabled={myRole !== "GM"}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
              {myRole === "GM" && (
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Enregistrer
                </button>
              )}
            </form>
          </section>

          <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <h2 className="text-lg font-semibold mb-4">Membres ({campaign.members.length})</h2>
            {myRole === "GM" && (
              <form onSubmit={handleInvite} className="mb-4 flex gap-2">
                <input
                  type="text"
                  required
                  placeholder="Pseudo ou email..."
                  value={inviteIdentifier}
                  onChange={(e) => setInviteIdentifier(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "PLAYER" | "GM")}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                >
                  <option value="PLAYER">Joueur</option>
                  <option value="GM">MJ</option>
                </select>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-slate-950"
                >
                  <UserPlus className="h-4 w-4" />
                </button>
              </form>
            )}

            <ul className="divide-y divide-slate-800">
              {campaign.members.map((m) => (
                <li key={m.userId} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-medium">{m.user.username}</span>
                    <span className="ml-2 text-xs text-slate-500">({m.role === "GM" ? "MJ" : "Joueur"})</span>
                  </div>
                  {myRole === "GM" && (
                    <button
                      onClick={() => handleRemoveMember(m.userId)}
                      className="text-slate-500 hover:text-rose-400"
                      title="Retirer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
              </div>
            )}
          </div>
          {id && (
            <div className="xl:col-span-1">
              <TableSidebar campaignId={id} isGm={myRole === "GM"} members={campaign.members} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

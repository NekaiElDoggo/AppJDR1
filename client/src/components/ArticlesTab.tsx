import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { EntityHoverCard, type EntityItem } from "./EntitiesTab";

interface Article {
  id: string;
  title: string;
  content: string;
  published: boolean;
  createdAt: string;
  author: { id: string; username: string };
}

function renderWithMentions(text: string, entities: EntityItem[]) {
  const parts = text.split(/(@[A-Za-zÀ-ÿ0-9_-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("@")) {
      const targetName = part.slice(1).toLowerCase();
      const match = entities.find((e) => e.name.toLowerCase().replace(/\s+/g, "_") === targetName || e.name.toLowerCase() === targetName);
      if (match) {
        return (
          <span key={idx} className="group relative inline-block cursor-pointer font-semibold text-amber-400 underline decoration-dotted">
            {part}
            <EntityHoverCard entity={match} />
          </span>
        );
      }
    }
    return <span key={idx}>{part}</span>;
  });
}

export default function ArticlesTab({ campaignId, isGm }: { campaignId: string; isGm: boolean }) {
  const [articles, setArticles] = useState<Article[]>([]);
  const [entities, setEntities] = useState<EntityItem[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [published, setPublished] = useState(true);

  const load = async () => {
    const [aRes, eRes] = await Promise.all([
      fetch(`/api/campaigns/${campaignId}/articles`),
      fetch(`/api/campaigns/${campaignId}/entities`),
    ]);
    if (aRes.ok) setArticles((await aRes.json()).articles);
    if (eRes.ok) setEntities((await eRes.json()).entities);
  };

  useEffect(() => {
    load();
  }, [campaignId]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/campaigns/${campaignId}/articles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, content, published }),
    });
    if (res.ok) {
      setTitle("");
      setContent("");
      load();
    }
  };

  const togglePublish = async (a: Article) => {
    await fetch(`/api/campaigns/${campaignId}/articles/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ published: !a.published }),
    });
    load();
  };

  return (
    <div className="space-y-6">
      {isGm && (
        <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-lg font-semibold">Publier un article / journal</h2>
          <input
            required
            placeholder="Titre de l'article..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <textarea
            rows={4}
            placeholder="Contenu (utilisez @NomEntité pour mentionner une fiche)..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
              Visible par les joueurs
            </label>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-slate-950"
            >
              <Plus className="h-4 w-4" /> Publier
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {articles.map((a) => (
          <article key={a.id} className="rounded-xl border border-slate-800 bg-slate-900 p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-amber-400">{a.title}</h3>
                <p className="text-xs text-slate-500">Par {a.author.username}</p>
              </div>
              {isGm && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => togglePublish(a)}
                    className="text-slate-400 hover:text-amber-400"
                    title={a.published ? "Publié" : "Brouillon"}
                  >
                    {a.published ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4 text-rose-400" />}
                  </button>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`Supprimer l'article "${a.title}" ?`)) return;
                      await fetch(`/api/campaigns/${campaignId}/articles/${a.id}`, { method: "DELETE" });
                      load();
                    }}
                    className="text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            <div className="mt-3 whitespace-pre-wrap text-sm text-slate-200 leading-relaxed">
              {renderWithMentions(a.content, entities)}
            </div>
          </article>
        ))}
        {articles.length === 0 && <p className="text-sm text-slate-500">Aucun article pour le moment.</p>}
      </div>
    </div>
  );
}

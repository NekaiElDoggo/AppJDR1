import { useEffect, useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

export type EntityType = "CHARACTER" | "NPC" | "MONSTER" | "ITEM" | "LOCATION";
export type FieldType =
  | "number"
  | "resource"
  | "text"
  | "textarea"
  | "image"
  | "currency"
  | "stat"
  | "bonuses";

export interface TemplateField {
  key: string;
  label: string;
  type: FieldType;
  defaultHidden?: boolean;
  min?: number;
  max?: number;
}

export interface SheetTemplate {
  id: string;
  name: string;
  entityType: EntityType;
  isPreset: boolean;
  fields: TemplateField[];
}

export default function TemplatesTab({ campaignId, isGm }: { campaignId: string; isGm: boolean }) {
  const [templates, setTemplates] = useState<SheetTemplate[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [entityType, setEntityType] = useState<EntityType>("CHARACTER");
  const [fields, setFields] = useState<TemplateField[]>([
    { key: "pv", label: "Points de Vie", type: "resource", defaultHidden: false },
    { key: "force", label: "Force", type: "stat", min: 1, max: 20, defaultHidden: false },
  ]);

  const load = async () => {
    const res = await fetch(`/api/campaigns/${campaignId}/templates`);
    if (res.ok) {
      const data = await res.json();
      setTemplates(data.templates);
    }
  };

  useEffect(() => {
    load();
  }, [campaignId]);

  const addField = () => {
    setFields((prev) => [
      ...prev,
      { key: `champ_${prev.length + 1}`, label: "Nouveau champ", type: "text", defaultHidden: false },
    ]);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const url = editingId
      ? `/api/campaigns/${campaignId}/templates/${editingId}`
      : `/api/campaigns/${campaignId}/templates`;
    const res = await fetch(url, {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, entityType, isPreset: true, fields }),
    });
    if (res.ok) {
      setEditingId(null);
      setName("");
      load();
    }
  };

  const startEdit = (t: SheetTemplate) => {
    setEditingId(t.id);
    setName(t.name);
    setEntityType(t.entityType);
    setFields(Array.isArray(t.fields) ? t.fields : []);
  };

  const handleDelete = async (templateId: string) => {
    if (!window.confirm("Supprimer ce modèle de fiche ?")) return;
    await fetch(`/api/campaigns/${campaignId}/templates/${templateId}`, { method: "DELETE" });
    load();
  };

  return (
    <div className="grid gap-6 md:grid-cols-2">
      {isGm && (
        <form onSubmit={handleCreate} className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-lg font-semibold">{editingId ? "Modifier le modèle" : "Créer un modèle de fiche"}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Nom du modèle (ex: PJ D&D)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <select
              value={entityType}
              onChange={(e) => setEntityType(e.target.value as EntityType)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="CHARACTER">Personnage (PJ)</option>
              <option value="NPC">PNJ</option>
              <option value="MONSTER">Monstre</option>
              <option value="ITEM">Objet</option>
              <option value="LOCATION">Lieu</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">Champs modulables</span>
              <button
                type="button"
                onClick={addField}
                className="inline-flex items-center gap-1 text-xs text-amber-400 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" /> Ajouter un champ
              </button>
            </div>
            {fields.map((f, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2">
                <input
                  value={f.label}
                  onChange={(e) => {
                    const label = e.target.value;
                    setFields((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, label, key: label.toLowerCase().replace(/[^a-z0-9]/g, "_") } : item
                      )
                    );
                  }}
                  placeholder="Libellé"
                  className="flex-1 min-w-[120px] rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs"
                />
                <select
                  value={f.type}
                  onChange={(e) =>
                    setFields((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, type: e.target.value as FieldType } : item))
                    )
                  }
                  className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs"
                >
                  <option value="number">Nombre</option>
                  <option value="stat">Stat (total)</option>
                  <option value="bonuses">Stats bonus (objets)</option>
                  <option value="resource">Ressource (Act/Max)</option>
                  <option value="text">Texte court</option>
                  <option value="textarea">Texte long</option>
                  <option value="currency">Bourse/Monnaie</option>
                  <option value="image">Image (URL)</option>
                </select>
                {(f.type === "number" || f.type === "stat" || f.type === "currency") && (
                  <>
                    <input
                      type="number"
                      aria-label="Minimum"
                      placeholder="Min"
                      title="Valeur minimum (optionnelle)"
                      value={f.min ?? ""}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, min: e.target.value === "" ? undefined : Number(e.target.value) }
                              : item
                          )
                        )
                      }
                      className="w-16 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs"
                    />
                    <input
                      type="number"
                      aria-label="Maximum"
                      placeholder="Max"
                      title="Valeur maximum (optionnelle)"
                      value={f.max ?? ""}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, max: e.target.value === "" ? undefined : Number(e.target.value) }
                              : item
                          )
                        )
                      }
                      className="w-16 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs"
                    />
                  </>
                )}
                {f.type !== "bonuses" && (
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <input
                      type="checkbox"
                      checked={Boolean(f.defaultHidden)}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, defaultHidden: e.target.checked } : item))
                        )
                      }
                    />
                    Caché MJ
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => setFields((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950">
              {editingId ? "Mettre à jour" : "Enregistrer le modèle"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setName("");
                }}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
              >
                Annuler
              </button>
            )}
          </div>
        </form>
      )}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Modèles existants ({templates.length})</h2>
        {templates.map((t) => (
          <div key={t.id} className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold">{t.name}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">{t.entityType}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {Array.isArray(t.fields) ? t.fields.map((f) => f.label).join(", ") : ""}
              </p>
            </div>
            {isGm && (
              <div className="flex items-center gap-2">
                <button onClick={() => startEdit(t)} className="text-slate-400 hover:text-amber-400" title="Modifier">
                  <Pencil className="h-4 w-4" />
                </button>
                <button onClick={() => handleDelete(t.id)} className="text-slate-500 hover:text-rose-400" title="Supprimer">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

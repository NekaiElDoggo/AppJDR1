import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, Plus, Trash2, Package, Sparkles } from "lucide-react";
import type { EntityType, SheetTemplate, TemplateField } from "./TemplatesTab";
import { useAuth } from "../context/AuthContext";
import { joinCampaign, leaveCampaign, socket } from "../lib/socket";

export interface StatusEffect {
  id: string;
  name: string;
  description: string;
  hiddenToPlayers: boolean;
}

export interface InventoryEntry {
  id: string;
  quantity: number;
  equipped: boolean;
  itemEntity: { id: string; name: string; imageUrl: string | null; bonuses?: StatBonus[] };
}

export interface StatBonus {
  statKey: string;
  value: number;
}

export interface EntityItem {
  id: string;
  type: EntityType;
  name: string;
  imageUrl: string | null;
  ownerId?: string | null;
  templateId: string | null;
  data: Record<string, unknown>;
  hiddenFields: string[];
  hiddenToPlayers: boolean;
  approved?: boolean;
  bonuses?: StatBonus[];
  statBonuses?: Record<string, number>;
  statuses: StatusEffect[];
  inventoryOwned: InventoryEntry[];
}

function clampNumeric(value: unknown, field: TemplateField): number {
  let n = Number(value);
  if (!Number.isFinite(n)) n = 0;
  if (field.min !== undefined) n = Math.max(field.min, n);
  if (field.max !== undefined) n = Math.min(field.max, n);
  return n;
}

export function EntityHoverCard({ entity }: { entity: EntityItem }) {
  return (
    <div className="pointer-events-none absolute left-0 top-full z-30 mt-1 hidden w-64 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl group-hover:block">
      <div className="flex items-center gap-2">
        {entity.imageUrl && <img src={entity.imageUrl} alt={entity.name} className="h-9 w-9 rounded object-cover" />}
        <div>
          <p className="text-sm font-semibold text-amber-400">{entity.name}</p>
          <p className="text-[11px] text-slate-400">{entity.type}</p>
        </div>
      </div>
      <div className="mt-2 space-y-1 text-xs text-slate-300">
        {Object.entries(entity.data || {}).slice(0, 4).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <span className="text-slate-400">{k}:</span>
            <span className="truncate">{typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function EntitiesTab({ campaignId, isGm }: { campaignId: string; isGm: boolean }) {
  const { user } = useAuth();
  const [entities, setEntities] = useState<EntityItem[]>([]);
  const [templates, setTemplates] = useState<SheetTemplate[]>([]);
  const [filterType, setFilterType] = useState<EntityType | "ALL">("ALL");
  const [selected, setSelected] = useState<EntityItem | null>(null);
  const [editData, setEditData] = useState<Record<string, unknown>>({});
  const [editHiddenFields, setEditHiddenFields] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState(false);

  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<EntityType>(isGm ? "NPC" : "CHARACTER");
  const [newTemplateId, setNewTemplateId] = useState("");
  const [statusName, setStatusName] = useState("");
  const [statusHidden, setStatusHidden] = useState(false);
  const [invItemId, setInvItemId] = useState("");
  const [bonuses, setBonuses] = useState<StatBonus[]>([]);

  const selectedIdRef = useRef<string | null>(null);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  const selectEntity = (ent: EntityItem | null) => {
    selectedIdRef.current = ent?.id ?? null;
    setSelected(ent);
    setEditData(ent?.data && typeof ent.data === "object" ? { ...ent.data } : {});
    setEditHiddenFields(Array.isArray(ent?.hiddenFields) ? [...ent.hiddenFields] : []);
    setBonuses(Array.isArray(ent?.bonuses) ? ent.bonuses.map((b) => ({ ...b })) : []);
  };

  const load = async () => {
    const [entRes, tplRes] = await Promise.all([
      fetch(`/api/campaigns/${campaignId}/entities`),
      fetch(`/api/campaigns/${campaignId}/templates`),
    ]);
    if (entRes.ok) {
      const d = await entRes.json();
      setEntities(d.entities);
      const wantedId = selectedIdRef.current;
      const next = isGm
        ? (wantedId ? d.entities.find((e: EntityItem) => e.id === wantedId) ?? null : null)
        : (d.entities.find((e: EntityItem) => e.type === "CHARACTER" && e.ownerId === user?.id) ?? null);
      selectEntity(next);
    }
    if (tplRes.ok) {
      const d = await tplRes.json();
      setTemplates(d.templates);
    }
    setLoaded(true);
  };
  loadRef.current = load;

  useEffect(() => {
    void load();
    joinCampaign(campaignId);
    const onEntitiesChanged = () => {
      void loadRef.current();
    };
    socket.on("entities_changed", onEntitiesChanged);
    return () => {
      socket.off("entities_changed", onEntitiesChanged);
      leaveCampaign(campaignId);
    };
  }, [campaignId]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    const tpl = templates.find((t) => t.id === newTemplateId);
    const hiddenFields = tpl ? tpl.fields.filter((f) => f.defaultHidden).map((f) => f.key) : [];
    const res = await fetch(`/api/campaigns/${campaignId}/entities`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        type: isGm ? newType : "CHARACTER",
        templateId: newTemplateId || null,
        hiddenFields,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      setError(d.error || "Erreur lors de la création");
      return;
    }
    if (d.pendingApproval) {
      setNotice("Personnage créé, en attente d'approbation par le MJ.");
    }
    setNewName("");
    load();
  };

  const handleSaveFields = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setNotice("");
    const data = { ...editData };
    for (const field of templateFields) {
      if (field.type === "number" || field.type === "stat" || field.type === "currency") {
        data[field.key] = clampNumeric(data[field.key], field);
      }
    }
    const res = await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data, ...(isGm ? { hiddenFields: editHiddenFields } : {}) }),
    });
    if (res.ok) {
      setNotice("Fiche enregistrée.");
      load();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Enregistrement impossible");
    }
  };

  const toggleEntityVisibility = async (ent: EntityItem) => {
    await fetch(`/api/campaigns/${campaignId}/entities/${ent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hiddenToPlayers: !ent.hiddenToPlayers }),
    });
    load();
  };

  const addStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !statusName) return;
    await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}/statuses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: statusName, hiddenToPlayers: statusHidden }),
    });
    setStatusName("");
    load();
  };

  const addInventoryItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || !invItemId) return;
    await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}/inventory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemEntityId: invItemId, quantity: 1 }),
    });
    setInvItemId("");
    load();
  };

  const addBonus = () => {
    setBonuses((prev) => [...prev, { statKey: statOptions[0]?.key ?? "", value: 1 }]);
  };

  const updateBonus = (index: number, patch: Partial<StatBonus>) => {
    setBonuses((prev) => prev.map((bonus, i) => (i === index ? { ...bonus, ...patch } : bonus)));
  };

  const removeBonus = (index: number) => {
    setBonuses((prev) => prev.filter((_, i) => i !== index));
  };

  const saveBonuses = async () => {
    if (!selected) return;
    setError("");
    setNotice("");
    const clean = bonuses
      .filter((bonus) => bonus.statKey.trim() !== "")
      .map((bonus) => ({ statKey: bonus.statKey, value: Math.trunc(Number(bonus.value) || 0) }));
    const res = await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bonuses: clean }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Enregistrement des bonus impossible");
      return;
    }
    setNotice("Bonus enregistrés.");
    load();
  };

  const visibleEntities = filterType === "ALL" ? entities : entities.filter((e) => e.type === filterType);
  const itemEntities = entities.filter((e) => e.type === "ITEM");
  const selectedTemplate = templates.find((t) => t.id === selected?.templateId);
  const templateFields: TemplateField[] = selectedTemplate?.fields ?? [];
  const availableTemplates = templates.filter((t) => t.entityType === (isGm ? newType : "CHARACTER"));
  const statOptions = (() => {
    const seen = new Map<string, string>();
    for (const template of templates) {
      if (template.entityType !== "CHARACTER") continue;
      for (const field of template.fields) {
        if ((field.type === "stat" || field.type === "number") && !seen.has(field.key)) {
          seen.set(field.key, field.label);
        }
      }
    }
    return [...seen].map(([key, label]) => ({ key, label }));
  })();

  const bonusEditor = (
    <div className="space-y-2">
      <div className="space-y-1.5">
        {bonuses.map((bonus, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <select
              value={bonus.statKey}
              onChange={(e) => updateBonus(index, { statKey: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
            >
              <option value="">Choisir une stat...</option>
              {statOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label} ({opt.key})
                </option>
              ))}
              {bonus.statKey && !statOptions.some((opt) => opt.key === bonus.statKey) && (
                <option value={bonus.statKey}>{bonus.statKey} (introuvable)</option>
              )}
            </select>
            <input
              type="number"
              step={1}
              value={bonus.value}
              onChange={(e) => updateBonus(index, { value: Number(e.target.value) })}
              className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
              aria-label="Valeur du bonus"
            />
            <button
              type="button"
              onClick={() => removeBonus(index)}
              className="text-slate-500 hover:text-rose-400"
              title="Retirer ce bonus"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={addBonus}
          disabled={statOptions.length === 0}
          className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          + Ajouter un bonus
        </button>
        <button
          type="button"
          onClick={saveBonuses}
          className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
        >
          Enregistrer les bonus
        </button>
      </div>
      <p className="text-[11px] text-slate-500">
        Les bonus s'appliquent uniquement quand l'objet est équipé.
      </p>
      {statOptions.length === 0 && (
        <p className="text-[11px] text-amber-400">
          Ajoutez un champ de type Stat ou Nombre dans un modèle de personnage.
        </p>
      )}
    </div>
  );

  const createForm = (
    <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
      <h3 className="text-sm font-semibold">Nouvelle fiche</h3>
      <input
        required
        placeholder="Nom..."
        value={newName}
        onChange={(e) => setNewName(e.target.value)}
        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
      />
      <div className="flex gap-2">
        {isGm && (
          <select
            value={newType}
            onChange={(e) => {
              setNewType(e.target.value as EntityType);
              setNewTemplateId("");
            }}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
          >
            <option value="NPC">PNJ</option>
            <option value="MONSTER">Monstre</option>
            <option value="ITEM">Objet</option>
            <option value="LOCATION">Lieu</option>
          </select>
        )}
        <select
          value={newTemplateId}
          onChange={(e) => setNewTemplateId(e.target.value)}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
        >
          <option value="">Sans modèle</option>
          {availableTemplates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      {notice && <p className="text-xs text-emerald-400">{notice}</p>}
      <button
        type="submit"
        className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500 py-1.5 text-xs font-semibold text-slate-950"
      >
        <Plus className="h-3.5 w-3.5" /> Créer
      </button>
    </form>
  );

  const detail = selected ? (
    <div className="space-y-6 rounded-xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {selected.imageUrl ? (
            <img
              src={selected.imageUrl}
              alt={selected.name}
              className="h-16 w-16 rounded-lg border border-slate-800 object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-slate-800 bg-slate-950 text-[10px] text-slate-600">
              Sans image
            </div>
          )}
          <div>
            <h2 className="text-xl font-bold text-amber-400">{selected.name}</h2>
            <p className="text-xs text-slate-400">
              {selected.type} {selectedTemplate ? `• Modèle : ${selectedTemplate.name}` : ""}
            </p>
            {selected.approved === false && (
              <span className="mt-1 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                En attente de validation du MJ
              </span>
            )}
          </div>
        </div>
        {(isGm || selected.approved !== true) && (
          <button
            onClick={async () => {
              if (!window.confirm(`Supprimer "${selected.name}" ?`)) return;
              const res = await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}`, { method: "DELETE" });
              if (!res.ok) {
                const d = await res.json().catch(() => ({}));
                setError(d.error || "Suppression impossible");
                return;
              }
              selectEntity(null);
              load();
            }}
            className="text-slate-400 hover:text-rose-400"
            title="Supprimer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Champs du modèle */}
      {templateFields.length > 0 && (
        <form onSubmit={handleSaveFields} noValidate className="space-y-3 border-t border-slate-800 pt-4">
          <h3 className="text-sm font-semibold">Champs de la fiche</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {templateFields
              .filter((f) => isGm || !editHiddenFields.includes(f.key))
              .map((f) => {
                const val = editData[f.key];
                const isHidden = editHiddenFields.includes(f.key);
                const isLocked = !isGm && selected.approved === true;
                const isStat = f.type === "stat";
                const isNumeric = f.type === "number" || f.type === "stat" || f.type === "currency";
                const base = Number(val) || 0;
                const bonus = Number(selected.statBonuses?.[f.key] ?? 0);
                return (
                  <div
                    key={f.key}
                    className={`rounded-lg border border-slate-800 bg-slate-950 p-2.5 ${
                      f.type === "bonuses" ? "sm:col-span-2" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-300">{f.label}</label>
                      {isGm && f.type !== "bonuses" && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditHiddenFields((prev) =>
                              prev.includes(f.key) ? prev.filter((k) => k !== f.key) : [...prev, f.key]
                            )
                          }
                          className="text-slate-400 hover:text-amber-400"
                          title={isHidden ? "Caché aux joueurs" : "Visible"}
                        >
                          {isHidden ? <EyeOff className="h-3.5 w-3.5 text-rose-400" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </div>
                    {f.type === "bonuses" ? (
                      selected.type === "ITEM" && isGm ? (
                        bonusEditor
                      ) : (
                        <p className="text-[11px] text-slate-500">Champ réservé aux fiches d'objets (MJ).</p>
                      )
                    ) : f.type === "textarea" ? (
                      <textarea
                        rows={2}
                        disabled={isLocked}
                        value={String(val ?? "")}
                        onChange={(e) => setEditData((d) => ({ ...d, [f.key]: e.target.value }))}
                        className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs disabled:opacity-60"
                      />
                    ) : f.type === "resource" ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          disabled={isLocked}
                          placeholder="Actuel"
                          value={Number((val as { cur?: number })?.cur ?? 0)}
                          onChange={(e) =>
                            setEditData((d) => ({
                              ...d,
                              [f.key]: { ...(val as object), cur: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs disabled:opacity-60"
                        />
                        <span className="text-slate-500">/</span>
                        <input
                          type="number"
                          disabled={isLocked}
                          placeholder="Max"
                          value={Number((val as { max?: number })?.max ?? 0)}
                          onChange={(e) =>
                            setEditData((d) => ({
                              ...d,
                              [f.key]: { ...(val as object), max: Number(e.target.value) },
                            }))
                          }
                          className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs disabled:opacity-60"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-1">
                          <input
                            type={isNumeric ? "number" : "text"}
                            disabled={isLocked}
                            value={String(val ?? "")}
                            min={f.min}
                            max={f.max}
                            title={f.min !== undefined ? `Minimum : ${f.min}` : undefined}
                            onBlur={() => {
                              if (!isNumeric) return;
                              setEditData((d) => ({ ...d, [f.key]: clampNumeric(d[f.key], f) }));
                            }}
                            onChange={(e) =>
                              setEditData((d) => ({
                                ...d,
                                [f.key]: isNumeric ? Number(e.target.value) : e.target.value,
                              }))
                            }
                            className="min-w-0 flex-1 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs disabled:opacity-60"
                          />
                          {isNumeric && f.max !== undefined && (
                            <span className="whitespace-nowrap text-[11px] text-slate-500">/ {f.max}</span>
                          )}
                        </div>
                        {isStat && (
                          <div className="mt-1 flex items-center justify-between text-[10px]">
                            <span className="text-slate-500">Total</span>
                            <span
                              className={
                                bonus > 0 ? "text-emerald-400" : bonus < 0 ? "text-rose-400" : "text-slate-200"
                              }
                            >
                              {base + bonus}
                              {bonus !== 0 && (
                                <span className="ml-1 text-slate-500">
                                  ({bonus > 0 ? "+" : ""}
                                  {bonus})
                                </span>
                              )}
                            </span>
                          </div>
                        )}
                        {!isStat && isNumeric && bonus !== 0 && (
                          <p className="mt-1 text-[10px] text-slate-400">
                            Total : {base + bonus}{" "}
                            <span className="text-slate-500">
                              ({bonus > 0 ? "+" : ""}
                              {bonus} objets)
                            </span>
                          </p>
                        )}
                        {f.type === "image" && Boolean(val) && (
                          <img
                            src={String(val)}
                            alt={f.label}
                            className="mt-2 max-h-40 w-full rounded object-contain border border-slate-800"
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
          </div>
          {(isGm || selected.approved !== true) && (
            <button type="submit" className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950">
              Enregistrer les champs
            </button>
          )}
        </form>
      )}

      {selected.type === "ITEM" && isGm && !templateFields.some((field) => field.type === "bonuses") && (
        <section className="border-t border-slate-800 pt-4">
          <h3 className="text-sm font-semibold mb-2">Stats bonus</h3>
          {bonusEditor}
        </section>
      )}

      <section className="border-t border-slate-800 pt-4">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2">
          <Sparkles className="h-4 w-4 text-amber-400" /> Statuts & Effets
        </h3>
        <div className="flex flex-wrap gap-2 mb-3">
          {selected.statuses.map((s) => (
            <span
              key={s.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs"
            >
              {s.name}
              {s.hiddenToPlayers && <EyeOff className="h-3 w-3 text-rose-400" />}
              <button
                onClick={async () => {
                  if (!window.confirm(`Retirer le statut "${s.name}" ?`)) return;
                  await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}/statuses/${s.id}`, {
                    method: "DELETE",
                  });
                  load();
                }}
                className="text-slate-500 hover:text-rose-400"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <form onSubmit={addStatus} className="flex flex-wrap gap-2">
          <input
            placeholder="Ajouter un statut (ex: Empoisonné)"
            value={statusName}
            onChange={(e) => setStatusName(e.target.value)}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
          />
          {isGm && (
            <label className="flex items-center gap-1 text-xs text-slate-400">
              <input type="checkbox" checked={statusHidden} onChange={(e) => setStatusHidden(e.target.checked)} />
              Caché MJ
            </label>
          )}
          <button type="submit" className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700">
            Ajouter
          </button>
        </form>
      </section>

      {(selected.type === "CHARACTER" || selected.type === "NPC") && (
        <section className="border-t border-slate-800 pt-4">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold mb-2">
            <Package className="h-4 w-4 text-amber-400" /> Inventaire
          </h3>
          <ul className="space-y-1.5 mb-3">
            {selected.inventoryOwned.map((inv) => {
              const itemEntity = entities.find((e) => e.id === inv.itemEntity.id);
              return (
                <li key={inv.id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-1.5 text-xs">
                  <span className="group relative inline-block">
                    {inv.itemEntity.name} ×{inv.quantity}
                    {itemEntity && <EntityHoverCard entity={itemEntity} />}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}/inventory/${inv.id}`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ equipped: !inv.equipped }),
                        });
                        load();
                      }}
                      className={`rounded px-2 py-0.5 ${
                        inv.equipped ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {inv.equipped ? "Équipé" : "Non équipé"}
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Retirer "${inv.itemEntity.name}" de l'inventaire ?`)) return;
                        await fetch(`/api/campaigns/${campaignId}/entities/${selected.id}/inventory/${inv.id}`, {
                          method: "DELETE",
                        });
                        load();
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <form onSubmit={addInventoryItem} className="flex gap-2">
            <select
              value={invItemId}
              onChange={(e) => setInvItemId(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            >
              <option value="">Choisir un objet de la campagne...</option>
              {itemEntities.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <button type="submit" className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700">
              Ajouter
            </button>
          </form>
        </section>
      )}
    </div>
  ) : (
    <div className="rounded-xl border border-dashed border-slate-800 p-12 text-center text-sm text-slate-500">
      Sélectionnez une entité pour afficher et gérer sa fiche, ses statuts et son inventaire.
    </div>
  );

  if (!isGm) {
    return (
      <div className="space-y-4">
        {!loaded ? (
          <p className="text-sm text-slate-500">Chargement de votre fiche...</p>
        ) : selected ? (
          <>
            <p className="text-xs text-slate-500">
              Votre fiche est affichée en permanence. Les modifications du MJ apparaissent en direct.
            </p>
            {error && <p className="text-sm text-rose-400">{error}</p>}
            {notice && <p className="text-sm text-emerald-400">{notice}</p>}
            {detail}
          </>
        ) : (
          <div className="max-w-xl space-y-3">
            <p className="text-sm text-slate-400">
              Créez votre personnage. Une fois créé, votre fiche remplacera ce formulaire.
            </p>
            {createForm}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4">
        {createForm}

        <div className="flex flex-wrap gap-1">
          {(["ALL", "CHARACTER", "NPC", "MONSTER", "ITEM", "LOCATION"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`rounded px-2 py-1 text-[11px] font-medium ${
                filterType === t ? "bg-amber-500 text-slate-950" : "bg-slate-900 text-slate-400"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          {visibleEntities.map((ent) => (
            <div
              key={ent.id}
              onClick={() => selectEntity(ent)}
              className={`group relative flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-sm ${
                selected?.id === ent.id
                  ? "border-amber-400 bg-slate-900"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="truncate">
                <span className="font-medium">{ent.name}</span>
                <span className="ml-2 text-[11px] text-slate-500">{ent.type}</span>
                {ent.approved === false && (
                  <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                    En attente MJ
                  </span>
                )}
              </div>
              {isGm && (
                <div className="flex items-center gap-1.5">
                  {ent.approved === false && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await fetch(`/api/campaigns/${campaignId}/entities/${ent.id}/approve`, { method: "POST" });
                        load();
                      }}
                      className="rounded bg-emerald-500/20 p-1 text-emerald-300 hover:bg-emerald-500/30"
                      title="Approuver ce personnage"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleEntityVisibility(ent);
                    }}
                    className="text-slate-400 hover:text-amber-400"
                    title={ent.hiddenToPlayers ? "Caché aux joueurs" : "Visible par les joueurs"}
                  >
                    {ent.hiddenToPlayers ? <EyeOff className="h-4 w-4 text-rose-400" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              )}
              <EntityHoverCard entity={ent} />
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-2">{detail}</div>
    </div>
  );
}

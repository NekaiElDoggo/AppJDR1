import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Eraser, Eye, EyeOff, MapPin, Paintbrush } from "lucide-react";
import type { EntityItem } from "./EntitiesTab";
import { joinCampaign, leaveCampaign, socket } from "../lib/socket";

interface MapMarker {
  id: string;
  x: number;
  y: number;
  label: string;
  hiddenToPlayers?: boolean;
}

interface MapData {
  imageUrl: string;
  cols: number;
  rows: number;
  fogOfWar: string[];
  markers: MapMarker[];
  tiles: Record<string, string>;
}

type Mode = "fog" | "marker" | "paint";

interface TilePreset {
  id: string;
  label: string;
  className: string;
  icon?: string;
}

const TILE_PRESETS: TilePreset[] = [
  { id: "floor", label: "Sol", className: "bg-stone-600/40" },
  { id: "wall", label: "Mur", className: "bg-slate-600" },
  { id: "door", label: "Porte", className: "bg-amber-700/80", icon: "🚪" },
  { id: "chest", label: "Coffre", className: "bg-yellow-600/80", icon: "🧰" },
  { id: "table", label: "Table", className: "bg-amber-800/80" },
  { id: "chair", label: "Chaise", className: "bg-amber-700/70", icon: "🪑" },
  { id: "bed", label: "Lit", className: "bg-indigo-700/70", icon: "🛏️" },
  { id: "barrel", label: "Tonneau", className: "bg-amber-900/80", icon: "🛢️" },
  { id: "crate", label: "Caisse", className: "bg-amber-800/90", icon: "📦" },
  { id: "tree", label: "Arbre", className: "bg-emerald-800/80", icon: "🌲" },
  { id: "bush", label: "Buisson", className: "bg-emerald-700/70", icon: "🌿" },
  { id: "rock", label: "Rocher", className: "bg-stone-500/80", icon: "🪨" },
  { id: "water", label: "Eau", className: "bg-sky-700/70", icon: "🌊" },
  { id: "lava", label: "Lave", className: "bg-red-700/80", icon: "🔥" },
  { id: "trap", label: "Piège", className: "bg-rose-800/70", icon: "⚠️" },
  { id: "stairs", label: "Escalier", className: "bg-stone-500", icon: "🪜" },
  { id: "altar", label: "Autel", className: "bg-violet-800/70", icon: "✨" },
  { id: "pillar", label: "Pilier", className: "bg-slate-500/80", icon: "▮" },
  { id: "torch", label: "Torche", className: "bg-orange-700/80", icon: "🕯️" },
  { id: "rubble", label: "Décombres", className: "bg-stone-600/80", icon: "▨" },
];

const TILE_BY_ID = new Map(TILE_PRESETS.map((tile) => [tile.id, tile]));
const MIN_CELL_PX = 32;
const MAX_GRID = 64;

function emptyMap(): MapData {
  return { imageUrl: "", cols: 12, rows: 8, fogOfWar: [], markers: [], tiles: {} };
}

function clampSize(value: number, max: number) {
  return Math.min(max, Math.max(1, Math.trunc(Number.isFinite(value) ? value : 1)));
}

function cellInBounds(key: string, cols: number, rows: number) {
  const [row, col] = key.split("-").map(Number);
  return Number.isInteger(row) && Number.isInteger(col) && row >= 0 && col >= 0 && row < rows && col < cols;
}

export default function MapsTab({ campaignId, isGm }: { campaignId: string; isGm: boolean }) {
  const [locations, setLocations] = useState<EntityItem[]>([]);
  const [selectedLocId, setSelectedLocId] = useState("");
  const [activeLocId, setActiveLocId] = useState<string | null>(null);
  const [publishMsg, setPublishMsg] = useState("");
  const [map, setMap] = useState<MapData>(emptyMap);
  const [mode, setMode] = useState<Mode>("fog");
  const [markerLabel, setMarkerLabel] = useState("");
  const [markerHidden, setMarkerHidden] = useState(false);
  const [selectedTile, setSelectedTile] = useState("wall");
  const [gridCols, setGridCols] = useState("12");
  const [gridRows, setGridRows] = useState("8");
  const [gridHint, setGridHint] = useState("");
  const [imageSize, setImageSize] = useState({ w: 0, h: 0 });
  const [saveError, setSaveError] = useState("");

  const mapRef = useRef(map);
  const locIdRef = useRef(selectedLocId);
  const paintingRef = useRef(false);

  useEffect(() => {
    locIdRef.current = selectedLocId;
  }, [selectedLocId]);

  const applyMap = (next: MapData) => {
    mapRef.current = next;
    setMap(next);
  };

  const persist = async (next: MapData) => {
    const locationId = locIdRef.current;
    if (!locationId) return;
    const res = await fetch(`/api/campaigns/${campaignId}/maps/${locationId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setSaveError(data.error || "Enregistrement de la carte impossible");
      return;
    }
    setSaveError("");
  };

  useEffect(() => {
    Promise.all([
      fetch(`/api/campaigns/${campaignId}/entities`).then((r) => r.json()),
      fetch(`/api/campaigns/${campaignId}/maps/active`).then((r) => r.json()),
    ]).then(([entData, activeData]) => {
      const locs = (entData.entities || []).filter((e: EntityItem) => e.type === "LOCATION");
      setLocations(locs);
      if (activeData.locationEntityId) {
        setActiveLocId(activeData.locationEntityId);
        setSelectedLocId(activeData.locationEntityId);
      } else if (isGm && locs.length > 0 && !selectedLocId) {
        setSelectedLocId(locs[0].id);
      }
    });
  }, [campaignId]);

  const loadMap = () => {
    if (!selectedLocId) return;
    fetch(`/api/campaigns/${campaignId}/maps/${selectedLocId}`)
      .then((r) => (r.ok ? r.json() : { map: null }))
      .then((d) => {
        const next: MapData = d.map
          ? {
              imageUrl: d.map.imageUrl || "",
              cols: d.map.cols ?? 12,
              rows: d.map.rows ?? 8,
              fogOfWar: Array.isArray(d.map.fogOfWar) ? d.map.fogOfWar : [],
              markers: Array.isArray(d.map.markers) ? d.map.markers : [],
              tiles: d.map.tiles && typeof d.map.tiles === "object" ? d.map.tiles : {},
            }
          : emptyMap();
        applyMap(next);
        setGridCols(String(next.cols));
        setGridRows(String(next.rows));
        setGridHint("");
        setImageSize({ w: 0, h: 0 });
      });
  };

  useEffect(() => {
    loadMap();
  }, [campaignId, selectedLocId]);

  useEffect(() => {
    joinCampaign(campaignId);
    return () => {
      leaveCampaign(campaignId);
    };
  }, [campaignId]);

  useEffect(() => {
    const onMapUpdated = (payload: { locationEntityId: string }) => {
      if (payload.locationEntityId === selectedLocId) loadMap();
    };
    const onActiveMap = (payload: { locationEntityId: string | null }) => {
      setActiveLocId(payload.locationEntityId);
      if (!isGm && payload.locationEntityId) {
        setSelectedLocId(payload.locationEntityId);
      }
    };
    const onReconnect = () => {
      void loadMap();
    };

    socket.on("map_updated", onMapUpdated);
    socket.on("active_map_changed", onActiveMap);
    socket.io.on("reconnect", onReconnect);
    return () => {
      socket.off("map_updated", onMapUpdated);
      socket.off("active_map_changed", onActiveMap);
      socket.io.off("reconnect", onReconnect);
    };
  }, [campaignId, selectedLocId, isGm]);

  // Fin de peinture : on enregistre une seule fois après le glisser.
  useEffect(() => {
    const stopPainting = () => {
      if (!paintingRef.current) return;
      paintingRef.current = false;
      void persist(mapRef.current);
    };
    window.addEventListener("pointerup", stopPainting);
    return () => window.removeEventListener("pointerup", stopPainting);
  }, [campaignId]);

  const maxCols = imageSize.w > 0 ? clampSize(Math.floor(imageSize.w / MIN_CELL_PX), MAX_GRID) : MAX_GRID;
  const maxRows = imageSize.h > 0 ? clampSize(Math.floor(imageSize.h / MIN_CELL_PX), MAX_GRID) : MAX_GRID;
  const oversize = imageSize.w > 0 && (map.cols > maxCols || map.rows > maxRows);
  const selectedLocation = locations.find((l) => l.id === selectedLocId);
  const activeLocation = locations.find((l) => l.id === activeLocId);

  const fogSet = useMemo(() => new Set(map.fogOfWar), [map.fogOfWar]);
  const cells = useMemo(() => {
    const list: string[] = [];
    for (let row = 0; row < map.rows; row += 1) {
      for (let col = 0; col < map.cols; col += 1) list.push(`${row}-${col}`);
    }
    return list;
  }, [map.cols, map.rows]);

  const toggleFogCell = (key: string) => {
    if (!isGm) return;
    const current = mapRef.current;
    const fogOfWar = current.fogOfWar.includes(key)
      ? current.fogOfWar.filter((k) => k !== key)
      : [...current.fogOfWar, key];
    const next = { ...current, fogOfWar };
    applyMap(next);
    void persist(next);
  };

  const paintCell = (key: string, erase: boolean) => {
    if (!isGm || mode !== "paint") return;
    const current = mapRef.current;
    const tile = erase || selectedTile === "" ? null : selectedTile;
    if (tile !== null && current.tiles[key] === tile) return;
    if (tile === null && !(key in current.tiles)) return;

    const tiles = { ...current.tiles };
    if (tile === null) delete tiles[key];
    else tiles[key] = tile;
    applyMap({ ...current, tiles });
  };

  const handleCellPointerDown = (e: PointerEvent<HTMLDivElement>, key: string) => {
    if (!isGm || e.button !== 0) return;
    if (mode === "fog") {
      e.stopPropagation();
      toggleFogCell(key);
      return;
    }
    if (mode === "paint") {
      e.stopPropagation();
      paintingRef.current = true;
      paintCell(key, false);
    }
  };

  const handleCellPointerEnter = (key: string) => {
    if (paintingRef.current) paintCell(key, false);
  };

  const handleCellContextMenu = (e: MouseEvent<HTMLDivElement>, key: string) => {
    if (!isGm || mode !== "paint") return;
    e.preventDefault();
    e.stopPropagation();
    paintCell(key, true);
    void persist(mapRef.current);
  };

  const handleMapClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!isGm || mode !== "marker") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    const newMarker: MapMarker = {
      id: crypto.randomUUID(),
      x,
      y,
      label: markerLabel.trim() || "Marqueur",
      hiddenToPlayers: markerHidden,
    };
    const next = { ...mapRef.current, markers: [...mapRef.current.markers, newMarker] };
    applyMap(next);
    void persist(next);
    setMarkerLabel("");
  };

  const updateImageUrl = (value: string) => {
    applyMap({ ...mapRef.current, imageUrl: value });
  };

  const saveImageUrl = () => {
    if (!isGm) return;
    void persist(mapRef.current);
  };

  const applyGridSize = () => {
    if (!isGm) return;
    const current = mapRef.current;
    const cols = clampSize(Number(gridCols), maxCols);
    const rows = clampSize(Number(gridRows), maxRows);
    const clamped = cols !== Number(gridCols) || rows !== Number(gridRows);
    setGridHint(
      clamped ? `Taille limitée à ${cols} × ${rows} pour garder des cases lisibles.` : ""
    );
    setGridCols(String(cols));
    setGridRows(String(rows));

    if (cols === current.cols && rows === current.rows) return;
    const fogOfWar = current.fogOfWar.filter((key) => cellInBounds(key, cols, rows));
    const tiles = Object.fromEntries(
      Object.entries(current.tiles).filter(([key]) => cellInBounds(key, cols, rows))
    );
    const next = { ...current, cols, rows, fogOfWar, tiles };
    applyMap(next);
    void persist(next);
  };

  const publishActiveMap = async () => {
    if (!selectedLocId || selectedLocation?.hiddenToPlayers) return;
    const res = await fetch(`/api/campaigns/${campaignId}/maps/active`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationEntityId: selectedLocId }),
    });
    if (res.ok) {
      setActiveLocId(selectedLocId);
      setPublishMsg("Carte affichée aux joueurs.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    setPublishMsg(data.error || "Impossible d'afficher cette carte");
  };

  const saveMarkers = (nextMarkers: MapMarker[]) => {
    const next = { ...mapRef.current, markers: nextMarkers };
    applyMap(next);
    void persist(next);
  };

  if (locations.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-500">
        {isGm ? (
          <>
            Créez d'abord une entité de type <strong>Lieu (LOCATION)</strong> dans l'onglet Fiches &
            Entités pour y associer une carte.
          </>
        ) : (
          "Aucune carte disponible pour le moment."
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        {isGm ? (
          <>
            <select
              value={selectedLocId}
              onChange={(e) => {
                setSelectedLocId(e.target.value);
                setPublishMsg("");
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.id === activeLocId ? " ✓" : ""}
                </option>
              ))}
            </select>
            <button
              onClick={publishActiveMap}
              disabled={!selectedLocId || selectedLocId === activeLocId || selectedLocation?.hiddenToPlayers}
              className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              {selectedLocId === activeLocId ? "Carte affichée aux joueurs" : "Afficher aux joueurs"}
            </button>
            <span className="text-[11px] text-slate-400">
              Vue joueurs : {activeLocation?.name ?? "aucune carte"}
            </span>
          </>
        ) : (
          <span className="text-sm font-semibold text-amber-400">
            {selectedLocation?.name || "En attente du MJ..."}
          </span>
        )}

        {isGm && (
          <>
            <input
              type="url"
              placeholder="URL image de fond (optionnelle)..."
              value={map.imageUrl}
              onChange={(e) => updateImageUrl(e.target.value)}
              onBlur={saveImageUrl}
              className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
            />
            <div className="flex rounded-lg border border-slate-700 overflow-hidden text-xs">
              <button
                onClick={() => setMode("fog")}
                className={`px-3 py-1.5 ${mode === "fog" ? "bg-amber-500 text-slate-950 font-semibold" : "bg-slate-950"}`}
              >
                Brouillard
              </button>
              <button
                onClick={() => setMode("marker")}
                className={`px-3 py-1.5 ${mode === "marker" ? "bg-amber-500 text-slate-950 font-semibold" : "bg-slate-950"}`}
              >
                Marqueur
              </button>
              <button
                onClick={() => setMode("paint")}
                className={`px-3 py-1.5 ${mode === "paint" ? "bg-amber-500 text-slate-950 font-semibold" : "bg-slate-950"}`}
              >
                Peinture
              </button>
            </div>

            {mode === "marker" && (
              <div className="flex items-center gap-2">
                <input
                  placeholder="Label du marqueur..."
                  value={markerLabel}
                  onChange={(e) => setMarkerLabel(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
                />
                <label className="flex items-center gap-1 text-xs text-slate-400">
                  <input type="checkbox" checked={markerHidden} onChange={(e) => setMarkerHidden(e.target.checked)} />
                  Caché MJ
                </label>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span>Grille</span>
              <input
                type="number"
                min={1}
                max={maxCols}
                value={gridCols}
                onChange={(e) => setGridCols(e.target.value)}
                className="w-14 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-center"
                aria-label="Colonnes"
              />
              <span>×</span>
              <input
                type="number"
                min={1}
                max={maxRows}
                value={gridRows}
                onChange={(e) => setGridRows(e.target.value)}
                className="w-14 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-center"
                aria-label="Lignes"
              />
              <button
                onClick={applyGridSize}
                className="rounded-lg bg-slate-800 px-3 py-1 text-xs hover:bg-slate-700"
              >
                Appliquer
              </button>
            </div>
          </>
        )}
      </div>

      {isGm && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500">
            {imageSize.w > 0
              ? `Image ${imageSize.w}×${imageSize.h} : jusqu'à ${maxCols}×${maxRows} cases (${MIN_CELL_PX} px minimum par case).`
              : `Jusqu'à ${MAX_GRID}×${MAX_GRID} cases. Ajoutez une image pour limiter selon sa taille.`}
          </p>
          {oversize && (
            <p className="text-[11px] text-amber-400">
              La grille actuelle dépasse la lisibilité conseillée pour cette image.
            </p>
          )}
          {selectedLocation?.hiddenToPlayers && (
            <p className="text-[11px] text-amber-400">
              Ce lieu est caché aux joueurs : ils ne verront pas sa carte.
            </p>
          )}
          {gridHint && <p className="text-[11px] text-amber-400">{gridHint}</p>}
          {publishMsg && <p className="text-[11px] text-slate-300">{publishMsg}</p>}
          {saveError && <p className="text-[11px] text-rose-400">{saveError}</p>}
        </div>
      )}

      {isGm && mode === "paint" && (
        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
          <div className="flex flex-wrap gap-1">
            {TILE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSelectedTile(preset.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                  selectedTile === preset.id
                    ? "bg-amber-500 text-slate-950"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                <span className={`inline-block h-3 w-3 rounded-sm ${preset.className}`} />
                {preset.icon ? `${preset.icon} ` : ""}
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedTile("")}
              className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                selectedTile === "" ? "bg-amber-500 text-slate-950" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              <Eraser className="h-3 w-3" /> Effacer
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Cliquez ou glissez pour peindre. Clic droit pour effacer une case.
          </p>
        </div>
      )}

      <div
        onClick={handleMapClick}
        className="relative w-full min-h-[200px] overflow-hidden rounded-xl border border-slate-800 bg-slate-950 select-none"
        style={map.imageUrl ? undefined : { aspectRatio: `${map.cols} / ${map.rows}` }}
      >
        {map.imageUrl ? (
          <img
            src={map.imageUrl}
            alt="Carte"
            className="block h-auto w-full object-contain"
            onLoad={(e) => setImageSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          />
        ) : (
          <div className="absolute inset-0 bg-slate-900" />
        )}

        {/* Grille : brouillard, cases peintes et cibles de peinture */}
        <div
          className={`absolute inset-0 grid ${
            isGm && (mode === "fog" || mode === "paint") ? "cursor-crosshair" : ""
          }`}
          style={{
            gridTemplateColumns: `repeat(${map.cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${map.rows}, minmax(0, 1fr))`,
          }}
        >
          {cells.map((key) => {
            const tile = TILE_BY_ID.get(map.tiles[key] ?? "");
            const revealed = fogSet.has(key);
            return (
              <div
                key={key}
                onPointerDown={(e) => handleCellPointerDown(e, key)}
                onPointerEnter={() => handleCellPointerEnter(key)}
                onContextMenu={(e) => handleCellContextMenu(e, key)}
                title={isGm && tile ? tile.label : undefined}
                className={`relative flex items-center justify-center border text-[10px] leading-none ${
                  !revealed && !isGm ? "border-slate-950" : "border-slate-800/30"
                } ${tile?.className ?? ""}`}
              >
                {tile?.icon && <span className="pointer-events-none select-none">{tile.icon}</span>}
                {!revealed && (
                  <span
                    className={`pointer-events-none absolute inset-0 ${
                      isGm ? "bg-slate-950/60" : "bg-slate-950"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Marqueurs */}
        {map.markers.map((m) => (
          <div
            key={m.id}
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
            onClick={(e) => e.stopPropagation()}
            className="absolute -translate-x-1/2 -translate-y-1/2 group"
          >
            <div className="flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-slate-950 shadow">
              <MapPin className="h-3 w-3" />
              {m.label}
              {m.hiddenToPlayers && <EyeOff className="h-3 w-3 text-rose-800" />}
              {isGm && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!window.confirm("Supprimer ce marqueur ?")) return;
                    saveMarkers(map.markers.filter((x) => x.id !== m.id));
                  }}
                  className="ml-1 hover:text-rose-800"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {isGm && (
        <p className="text-xs text-slate-500 flex items-center gap-1">
          <Eye className="h-3.5 w-3.5" /> Brouillard : cliquez sur les cases pour les révéler ou les masquer.
          {mode === "paint" && (
            <span className="ml-2 flex items-center gap-1">
              <Paintbrush className="h-3.5 w-3.5" /> Peinture : cliquez ou glissez pour poser le décor.
            </span>
          )}
        </p>
      )}
    </div>
  );
}

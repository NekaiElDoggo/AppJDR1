import { useEffect, useState, type MouseEvent } from "react";
import { Eye, EyeOff, MapPin } from "lucide-react";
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
  fogOfWar: string[];
  markers: MapMarker[];
}

const COLS = 12;
const ROWS = 8;

export default function MapsTab({ campaignId, isGm }: { campaignId: string; isGm: boolean }) {
  const [locations, setLocations] = useState<EntityItem[]>([]);
  const [selectedLocId, setSelectedLocId] = useState("");
  const [map, setMap] = useState<MapData>({ imageUrl: "", fogOfWar: [], markers: [] });
  const [mode, setMode] = useState<"fog" | "marker">("fog");
  const [markerLabel, setMarkerLabel] = useState("");
  const [markerHidden, setMarkerHidden] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch(`/api/campaigns/${campaignId}/entities`).then((r) => r.json()),
      fetch(`/api/campaigns/${campaignId}/maps/active`).then((r) => r.json()),
    ]).then(([entData, activeData]) => {
      const locs = (entData.entities || []).filter((e: EntityItem) => e.type === "LOCATION");
      setLocations(locs);
      if (activeData.locationEntityId) {
        setSelectedLocId(activeData.locationEntityId);
      } else if (isGm && locs.length > 0 && !selectedLocId) {
        setSelectedLocId(locs[0].id);
      }
    });
  }, [campaignId]);

  const loadMap = () => {
    if (!selectedLocId) return;
    fetch(`/api/campaigns/${campaignId}/maps/${selectedLocId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.map) {
          setMap({
            imageUrl: d.map.imageUrl || "",
            fogOfWar: Array.isArray(d.map.fogOfWar) ? d.map.fogOfWar : [],
            markers: Array.isArray(d.map.markers) ? d.map.markers : [],
          });
        } else {
          setMap({ imageUrl: "", fogOfWar: [], markers: [] });
        }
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
      if (payload.locationEntityId === selectedLocId) {
        loadMap();
      }
    };
    const onActiveMap = (payload: { locationEntityId: string | null }) => {
      if (payload.locationEntityId) {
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
  }, [campaignId, selectedLocId]);

  const saveMap = async (next: MapData) => {
    setMap(next);
    await fetch(`/api/campaigns/${campaignId}/maps/${selectedLocId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
  };

  const toggleFogCell = (key: string) => {
    if (!isGm) return;
    const exists = map.fogOfWar.includes(key);
    const fogOfWar = exists ? map.fogOfWar.filter((k) => k !== key) : [...map.fogOfWar, key];
    saveMap({ ...map, fogOfWar });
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
    saveMap({ ...map, markers: [...map.markers, newMarker] });
    setMarkerLabel("");
  };

  if (locations.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-500">
        Créez d'abord une entité de type <strong>Lieu (LOCATION)</strong> dans l'onglet Fiches & Entités pour y associer une carte.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
        {isGm ? (
          <select
            value={selectedLocId}
            onChange={(e) => {
              const locId = e.target.value;
              setSelectedLocId(locId);
              fetch(`/api/campaigns/${campaignId}/maps/active`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ locationEntityId: locId }),
              });
            }}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm"
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm font-semibold text-amber-400">
            {locations.find((l) => l.id === selectedLocId)?.name || "En attente du MJ..."}
          </span>
        )}

        {isGm && (
          <>
            <input
              type="url"
              placeholder="URL image de la carte..."
              value={map.imageUrl}
              onChange={(e) => setMap((m) => ({ ...m, imageUrl: e.target.value }))}
              onBlur={() => saveMap(map)}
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
          </>
        )}
      </div>

      <div
        onClick={handleMapClick}
        className="relative w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950 select-none"
      >
        {map.imageUrl ? (
          <img src={map.imageUrl} alt="Carte" className="block h-auto w-full object-contain" />
        ) : (
          <div className="flex aspect-[3/2] w-full items-center justify-center text-sm text-slate-500">
            Aucune image de carte définie
          </div>
        )}

        {/* Grille Brouillard de guerre (cellules révélées stockées dans fogOfWar) */}
        <div
          className="absolute inset-0 grid"
          style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${ROWS}, 1fr)` }}
        >
          {Array.from({ length: ROWS * COLS }).map((_, idx) => {
            const r = Math.floor(idx / COLS);
            const c = idx % COLS;
            const key = `${r}-${c}`;
            const revealed = map.fogOfWar.includes(key);
            return (
              <div
                key={key}
                onClick={(e) => {
                  if (mode === "fog" && isGm) {
                    e.stopPropagation();
                    toggleFogCell(key);
                  }
                }}
                className={`border border-slate-800/20 transition ${
                  revealed ? "bg-transparent" : isGm ? "bg-slate-950/60 hover:bg-slate-950/40" : "bg-slate-950"
                }`}
              />
            );
          })}
        </div>

        {/* Marqueurs */}
        {map.markers.map((m) => (
          <div
            key={m.id}
            style={{ left: `${m.x}%`, top: `${m.y}%` }}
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
                    saveMap({ ...map, markers: map.markers.filter((x) => x.id !== m.id) });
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
          <Eye className="h-3.5 w-3.5" /> Mode Brouillard : cliquez sur les cases pour révéler/masquer la carte aux joueurs.
        </p>
      )}
    </div>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Dices, MessageSquare, Plus, Send, Swords } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { joinCampaign, leaveCampaign, socket } from "../lib/socket";

interface MemberOption {
  userId: string;
  user: { id: string; username: string };
}

interface ChatMessage {
  id: string;
  content: string;
  sender: { id: string; username: string };
  recipient: { id: string; username: string } | null;
}

interface DiceRoll {
  id: string;
  expression: string;
  total: number;
  isSecretGm: boolean;
  results: { rolls: number[] };
  user: { id: string; username: string };
}

interface InitiativeEntry {
  id: string;
  initiative: number;
  isCurrentTurn: boolean;
  entity: { id: string; name: string; type: string };
}

interface DiceRequest {
  requestId: string;
  targetUserId: string;
  targetUsername: string;
  expression: string;
  reason: string;
  resolvedRoll?: DiceRoll;
}

interface EntityOption {
  id: string;
  name: string;
  type: string;
}

const DICE_PRESETS = ["1d4", "1d6", "1d8", "1d10", "1d12", "1d20", "1d100"];
const INITIATIVE_TYPES = ["CHARACTER", "NPC", "MONSTER"];

export default function TableSidebar({
  campaignId,
  isGm,
  members,
}: {
  campaignId: string;
  isGm: boolean;
  members: MemberOption[];
}) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [rolls, setRolls] = useState<DiceRoll[]>([]);
  const [initiatives, setInitiatives] = useState<InitiativeEntry[]>([]);
  const [entities, setEntities] = useState<EntityOption[]>([]);

  const [chatText, setChatText] = useState("");
  const [recipientId, setRecipientId] = useState("");
  const [diceExpr, setDiceExpr] = useState("1d20");
  const [dicePublic, setDicePublic] = useState(false);
  const [reqTargetId, setReqTargetId] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [activeDiceReq, setActiveDiceReq] = useState<DiceRequest | null>(null);
  const [initEntityId, setInitEntityId] = useState("");
  const [initValue, setInitValue] = useState("0");
  const [showDice, setShowDice] = useState(true);
  const [showInit, setShowInit] = useState(true);

  const loadAll = async () => {
    const [mRes, dRes, iRes, eRes] = await Promise.all([
      fetch(`/api/campaigns/${campaignId}/messages`),
      fetch(`/api/campaigns/${campaignId}/dice`),
      fetch(`/api/campaigns/${campaignId}/initiative`),
      fetch(`/api/campaigns/${campaignId}/entities`),
    ]);
    if (mRes.ok) setMessages((await mRes.json()).messages);
    if (dRes.ok) setRolls((await dRes.json()).rolls);
    if (iRes.ok) setInitiatives((await iRes.json()).entries);
    if (eRes.ok) setEntities((await eRes.json()).entities);
  };

  useEffect(() => {
    joinCampaign(campaignId);
    void loadAll();

    const onChat = (msg: ChatMessage) => setMessages((prev) => [...prev, msg]);
    const onDice = (roll: DiceRoll) => setRolls((prev) => [roll, ...prev]);
    const onRequest = (req: DiceRequest) => setActiveDiceReq(req);
    const onResolved = ({ requestId, roll }: { requestId: string; roll: DiceRoll }) => {
      setActiveDiceReq((prev) => (prev && prev.requestId === requestId ? { ...prev, resolvedRoll: roll } : prev));
    };
    const onInitiative = async () => {
      const r = await fetch(`/api/campaigns/${campaignId}/initiative`);
      if (r.ok) setInitiatives((await r.json()).entries);
    };
    const onReconnect = () => {
      void loadAll();
    };

    socket.on("chat_message", onChat);
    socket.on("dice_roll", onDice);
    socket.on("dice_request", onRequest);
    socket.on("dice_request_resolved", onResolved);
    socket.on("initiative_updated", onInitiative);
    socket.io.on("reconnect", onReconnect);

    return () => {
      socket.off("chat_message", onChat);
      socket.off("dice_roll", onDice);
      socket.off("dice_request", onRequest);
      socket.off("dice_request_resolved", onResolved);
      socket.off("initiative_updated", onInitiative);
      socket.io.off("reconnect", onReconnect);
      leaveCampaign(campaignId);
    };
  }, [campaignId]);

  useEffect(() => {
    if (!activeDiceReq) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveDiceReq(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeDiceReq]);

  const sendChat = (e: FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    socket.emit("chat_message", {
      campaignId,
      content: chatText,
      recipientId: recipientId || undefined,
    });
    setChatText("");
  };

  const rollDice = async (expr: string, requestId?: string) => {
    await fetch(`/api/campaigns/${campaignId}/dice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expression: expr,
        ...(requestId ? { requestId } : {}),
        ...(isGm ? { secret: !dicePublic } : {}),
      }),
    });
  };

  const requestPlayerRoll = async (e: FormEvent) => {
    e.preventDefault();
    if (!reqTargetId) return;
    await fetch(`/api/campaigns/${campaignId}/dice/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId: reqTargetId, expression: diceExpr, reason: reqReason }),
    });
    setReqReason("");
  };

  const addInitiative = async (e: FormEvent) => {
    e.preventDefault();
    if (!initEntityId) return;
    await fetch(`/api/campaigns/${campaignId}/initiative`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityId: initEntityId, initiative: Number(initValue) || 0 }),
    });
    setInitValue("0");
  };

  const removeInitiative = async (entryId: string) => {
    await fetch(`/api/campaigns/${campaignId}/initiative/${entryId}`, { method: "DELETE" });
  };

  const initiativeEntities = entities.filter((e) => INITIATIVE_TYPES.includes(e.type));

  return (
    <aside className="space-y-4">
      {/* Tracker d'initiative */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
        <button
          onClick={() => setShowInit((v) => !v)}
          className="flex w-full items-center justify-between text-sm font-semibold"
        >
          <span className="flex items-center gap-1.5">
            <Swords className="h-4 w-4 text-amber-400" /> Initiative ({initiatives.length})
          </span>
          {showInit ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showInit && (
          <div className="mt-3 space-y-2">
            {initiatives.map((e) => (
              <div
                key={e.id}
                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                  e.isCurrentTurn ? "border border-amber-400 bg-amber-500/10" : "bg-slate-950"
                }`}
              >
                <span className="font-medium">{e.entity.name}</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-slate-400">{e.initiative}</span>
                  {isGm && (
                    <button
                      onClick={() => removeInitiative(e.id)}
                      className="text-slate-500 hover:text-rose-400"
                      title="Retirer"
                    >
                      ×
                    </button>
                  )}
                </span>
              </div>
            ))}
            {isGm && (
              <form onSubmit={addInitiative} className="flex gap-1.5 border-t border-slate-800 pt-2">
                <select
                  required
                  value={initEntityId}
                  onChange={(e) => setInitEntityId(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                >
                  <option value="">Ajouter une entité...</option>
                  {initiativeEntities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={initValue}
                  onChange={(e) => setInitValue(e.target.value)}
                  placeholder="Init."
                  className="w-14 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-800 px-2 py-1 text-slate-300 hover:bg-slate-700"
                  title="Ajouter à l'initiative"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
            {isGm && initiatives.length > 0 && (
              <button
                onClick={() => fetch(`/api/campaigns/${campaignId}/initiative/next`, { method: "POST" })}
                className="w-full rounded-lg bg-slate-800 py-1 text-xs hover:bg-slate-700"
              >
                Tour suivant
              </button>
            )}
          </div>
        )}
      </div>

      {/* Lanceur de dés */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
        <button
          onClick={() => setShowDice((v) => !v)}
          className="flex w-full items-center justify-between text-sm font-semibold"
        >
          <span className="flex items-center gap-1.5">
            <Dices className="h-4 w-4 text-amber-400" /> Lanceur de dés
          </span>
          {showDice ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showDice && (
          <div className="mt-3 space-y-3">
            {isGm ? (
              <>
                <div className="flex flex-wrap gap-1">
                  {DICE_PRESETS.map((d) => (
                    <button
                      key={d}
                      onClick={() => rollDice(d)}
                      className="rounded bg-slate-800 px-2 py-1 text-[11px] font-mono hover:bg-amber-500 hover:text-slate-950"
                    >
                      {d}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    rollDice(diceExpr);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={diceExpr}
                    onChange={(e) => setDiceExpr(e.target.value)}
                    placeholder="2d6+3"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-mono"
                  />
                  <button type="submit" className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950">
                    Lancer
                  </button>
                </form>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <input type="checkbox" checked={dicePublic} onChange={(e) => setDicePublic(e.target.checked)} />
                  Jet public (sinon secret MJ)
                </label>

                <form onSubmit={requestPlayerRoll} className="space-y-1.5 border-t border-slate-800 pt-2">
                  <p className="text-[11px] font-semibold text-slate-400">Demander un jet à un joueur</p>
                  <select
                    required
                    value={reqTargetId}
                    onChange={(e) => setReqTargetId(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                  >
                    <option value="">Choisir un joueur...</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.user.username}
                      </option>
                    ))}
                  </select>
                  <input
                    value={reqReason}
                    onChange={(e) => setReqReason(e.target.value)}
                    placeholder="Raison (ex: Jet de Perception)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                  />
                  <button type="submit" className="w-full rounded-lg bg-sky-500/20 text-sky-300 py-1 text-xs font-semibold hover:bg-sky-500/30">
                    Envoyer la demande ({diceExpr})
                  </button>
                </form>
              </>
            ) : (
              <p className="text-[11px] text-slate-400">En attente d'une demande de lancer de dés du MJ.</p>
            )}
            <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
              {rolls.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded bg-slate-950 px-2 py-1">
                  <span>
                    <strong className="text-slate-200">{r.user.username}</strong>{" "}
                    <span className="font-mono text-slate-400">({r.expression})</span>
                    {r.isSecretGm && (
                      <span className="ml-1 rounded bg-rose-500/20 px-1 text-[10px] text-rose-300">Secret MJ</span>
                    )}
                  </span>
                  <span className="font-bold text-amber-400">{r.total}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Chat temps réel */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 flex flex-col h-80">
        <div className="flex items-center justify-between mb-2">
          <span className="flex items-center gap-1.5 text-sm font-semibold">
            <MessageSquare className="h-4 w-4 text-amber-400" /> Chat
          </span>
          <select
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px]"
          >
            <option value="">Public</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                Privé → {m.user.username}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 text-xs pr-1">
          {messages.map((m) => (
            <div key={m.id} className={`rounded px-2 py-1 ${m.recipient ? "bg-purple-950/50 border border-purple-800/40" : "bg-slate-950"}`}>
              <span className="font-semibold text-amber-400">{m.sender.username}</span>
              {m.recipient && <span className="text-purple-300"> → {m.recipient.username}</span>}:{" "}
              <span className="text-slate-200">{m.content}</span>
            </div>
          ))}
        </div>

        <form onSubmit={sendChat} className="mt-2 flex gap-1.5">
          <input
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="Message..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
          />
          <button type="submit" className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-slate-950">
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      {/* Popup demande de lancer de dés visible par toute la partie */}
      {activeDiceReq && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Demande de lancer de dés"
        >
          <div className="w-full max-w-sm rounded-xl border border-amber-500/50 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-amber-400 font-bold">
              <Dices className="h-5 w-5" />
              <span>Demande de lancer de dés</span>
            </div>
            <p className="text-sm text-slate-200">
              <strong>{activeDiceReq.targetUsername}</strong> doit lancer{" "}
              <span className="font-mono text-amber-300">{activeDiceReq.expression}</span>
              {activeDiceReq.reason ? ` (${activeDiceReq.reason})` : ""}.
            </p>
            {activeDiceReq.resolvedRoll ? (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-center">
                <p className="text-xs text-slate-300">Résultat :</p>
                <p className="text-2xl font-bold text-amber-400">{activeDiceReq.resolvedRoll.total}</p>
              </div>
            ) : activeDiceReq.targetUserId === user?.id ? (
              <button
                onClick={() => rollDice(activeDiceReq.expression, activeDiceReq.requestId)}
                className="w-full rounded-lg bg-amber-500 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                Lancer les dés ({activeDiceReq.expression})
              </button>
            ) : (
              <p className="text-xs text-slate-400 italic">En attente du lancer de {activeDiceReq.targetUsername}...</p>
            )}
            <button
              onClick={() => setActiveDiceReq(null)}
              className="w-full rounded-lg border border-slate-700 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}

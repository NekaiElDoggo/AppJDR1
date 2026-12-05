import assert from "node:assert/strict";
import { rollDiceExpression } from "./utils/dice.js";
import { sanitizeEntityForRole } from "./utils/sanitize.js";

// 1. Tests du lanceur de dés
const d20 = rollDiceExpression("1d20");
assert.ok(d20 && d20.total >= 1 && d20.total <= 20, "1d20 hors bornes");

const mod = rollDiceExpression("2d6+3");
assert.ok(mod && mod.rolls.length === 2 && mod.total >= 5 && mod.total <= 15, "2d6+3 hors bornes");

const adv = rollDiceExpression("2d20kh1");
assert.ok(adv && adv.kept.length === 1 && adv.total === Math.max(...adv.rolls), "2d20kh1 invalide");

assert.equal(rollDiceExpression("invalid"), null, "Expression invalide doit retourner null");

// 2. Tests anti-triche côté serveur (sanitizeEntityForRole)
const secretEntity = {
  id: "e1",
  ownerId: "u2",
  hiddenToPlayers: true,
  hiddenFields: ["secret_note"],
  data: { pv: 10, secret_note: "Traître" },
  statuses: [
    { id: "s1", name: "Blessé", hiddenToPlayers: false },
    { id: "s2", name: "Maudit", hiddenToPlayers: true },
  ],
};

assert.equal(sanitizeEntityForRole(secretEntity, "PLAYER", "u1"), null, "Entité cachée doit être null pour un autre joueur");
assert.ok(sanitizeEntityForRole(secretEntity, "GM", "gm1") !== null, "Entité cachée visible pour le MJ");

const publicEntity = { ...secretEntity, hiddenToPlayers: false };
const sanitized = sanitizeEntityForRole(publicEntity, "PLAYER", "u1");
assert.ok(sanitized !== null);
assert.equal((sanitized.data as Record<string, unknown>).secret_note, undefined, "Champ caché doit être filtré");
assert.equal((sanitized.data as Record<string, unknown>).pv, 10, "Champ public doit être conservé");
assert.equal(sanitized.statuses?.length, 1, "Statut caché doit être filtré");

console.log("Tous les tests unitaires (dice + sanitize) ont réussi !");

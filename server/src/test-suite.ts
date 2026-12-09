import assert from "node:assert/strict";
import { rollDiceExpression } from "./utils/dice.js";
import { sanitizeEntityForRole } from "./utils/sanitize.js";
import { isEntityType, text } from "./utils/validate.js";

// 1. Lanceur de dés
const d20 = rollDiceExpression("1d20");
assert.ok(d20 && d20.total >= 1 && d20.total <= 20, "1d20 hors bornes");

const mod = rollDiceExpression("2d6+3");
assert.ok(mod && mod.rolls.length === 2 && mod.total >= 5 && mod.total <= 15, "2d6+3 hors bornes");

const adv = rollDiceExpression("2d20kh1");
assert.ok(adv && adv.kept.length === 1 && adv.total === Math.max(...adv.rolls), "2d20kh1 invalide");

const dis = rollDiceExpression("2d20kl1");
assert.ok(dis && dis.kept.length === 1 && dis.total === Math.min(...dis.rolls), "2d20kl1 invalide");

assert.equal(rollDiceExpression("invalid"), null, "Expression invalide doit retourner null");
assert.equal(rollDiceExpression("1d20+"), null, "Expression incomplète doit retourner null");

// 2. Anti-triche : entités, champs, statuts et objets cachés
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

assert.equal(
  sanitizeEntityForRole(secretEntity, "PLAYER", "u1"),
  null,
  "Entité cachée doit être null pour un autre joueur"
);
assert.ok(sanitizeEntityForRole(secretEntity, "GM", "gm1") !== null, "Entité cachée visible pour le MJ");

const publicEntity = {
  ...secretEntity,
  hiddenToPlayers: false,
  inventoryOwned: [
    { id: "i1", quantity: 1, itemEntity: { id: "it1", name: "Dague", hiddenToPlayers: false } },
    { id: "i2", quantity: 1, itemEntity: { id: "it2", name: "Anneau maudit", hiddenToPlayers: true } },
  ],
};

const sanitized = sanitizeEntityForRole(publicEntity, "PLAYER", "u1");
assert.ok(sanitized !== null);
assert.equal((sanitized.data as Record<string, unknown>).secret_note, undefined, "Champ caché filtré");
assert.equal((sanitized.data as Record<string, unknown>).pv, 10, "Champ public conservé");
assert.equal(sanitized.statuses?.length, 1, "Statut caché filtré");
assert.equal(sanitized.inventoryOwned?.length, 1, "Objet caché filtré de l'inventaire");
assert.equal(sanitized.inventoryOwned?.[0].itemEntity?.name, "Dague", "Objet public conservé");

const gmView = sanitizeEntityForRole(publicEntity, "GM", "gm1");
assert.equal(gmView?.inventoryOwned?.length, 2, "Le MJ voit tout l'inventaire");

// 3. Validation d'entrée
assert.equal(isEntityType("NPC"), true);
assert.equal(isEntityType("CHARACTER"), true);
assert.equal(isEntityType("DRAGON"), false);
assert.equal(isEntityType(42), false);
assert.equal(text("  Table  "), "Table");
assert.equal(text("   "), null);
assert.equal(text(42), null);
assert.equal(text("x".repeat(501)), null);

console.log("Tests unitaires réussis : dés, filtrage des secrets, validation.");

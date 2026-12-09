import assert from "node:assert/strict";
import { rollDiceExpression } from "./utils/dice.js";
import { sanitizeEntityForRole } from "./utils/sanitize.js";
import { clampGridSize, isCellInBounds, normalizeFog, normalizeTiles } from "./utils/mapGrid.js";
import { normalizeBonuses } from "./utils/bonuses.js";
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

// 4. Grille de carte
assert.equal(clampGridSize(12, 8), 12);
assert.equal(clampGridSize(0, 8), 1);
assert.equal(clampGridSize(500, 8), 64);
assert.equal(clampGridSize("abc", 8), 8);
assert.equal(isCellInBounds("0-0", 3, 2), true);
assert.equal(isCellInBounds("1-2", 3, 2), true);
assert.equal(isCellInBounds("2-0", 3, 2), false, "ligne hors grille");
assert.equal(isCellInBounds("0-3", 3, 2), false, "colonne hors grille");
assert.equal(isCellInBounds("x-1", 3, 2), false);
assert.deepEqual(normalizeFog(["0-0", "0-0", "9-9", 5], 3, 2), ["0-0"], "clés hors grille ignorées");
assert.deepEqual(
  normalizeTiles({ "0-0": "wall", "1-2": "chest", "5-5": "wall", "0-1": 7 }, 3, 2),
  { "0-0": "wall", "1-2": "chest" },
  "cases valides conservées, autres ignorées"
);
assert.equal(normalizeFog("nope", 3, 2), null);
assert.equal(normalizeTiles("nope", 3, 2), null);
assert.equal(normalizeTiles([], 3, 2), null);

// 5. Bonus d'objets
assert.deepEqual(normalizeBonuses([{ statKey: "force", value: 2 }]), [{ statKey: "force", value: 2 }]);
assert.deepEqual(
  normalizeBonuses([
    { statKey: "force", value: 2 },
    { statKey: "force", value: -3 },
  ]),
  [
    { statKey: "force", value: 2 },
    { statKey: "force", value: -3 },
  ]
);
assert.deepEqual(normalizeBonuses([{ statKey: "force", value: 5000 }]), [{ statKey: "force", value: 999 }]);
assert.equal(normalizeBonuses("nope"), null);
assert.equal(normalizeBonuses([{ statKey: "", value: 1 }]), null);
assert.equal(normalizeBonuses([{ statKey: "force", value: "abc" }]), null);
assert.equal(normalizeBonuses(Array.from({ length: 21 }, () => ({ statKey: "force", value: 1 }))), null);

console.log("Tests unitaires réussis : dés, secrets, validation, grille, bonus.");

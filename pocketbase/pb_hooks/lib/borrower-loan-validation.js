/**
 * Validation des items d'une demande d'emprunt emprunteur — logique pure,
 * sans `$app`, sans require inter-libs.
 *
 * Contrat unique partagé par la création (`lib/borrower-loan-create.js`) et
 * l'édition (`lib/borrower-loan-edit.js`) d'un prêt : les deux décisions
 * reçoivent `validateLoanItems` comme fait obligatoire, chargé par leur
 * handler respectif (`borrower-loan-create.pb.js`, `borrower-loan-update.pb.js`).
 * Aucune copie de secours locale dans les décisions.
 *
 * `validateLoanItems(submittedItems, catalogueRaw)` applique, dans l'ordre :
 *   - liste absente ou vide → `emptyItems` ;
 *   - item non-objet ou `materielId` absent → `invalidItem` ;
 *   - `materielId` répété → `duplicateItem` ;
 *   - `materielId` hors du catalogue frais de l'équipe → `unknownItem` ;
 *   - quantité non entière ou < 1 → `invalidQuantity` (nom du matériel) ;
 *   - stock exploitable (`quantity - repairQuantity`) <= 0 → `outOfStock` ;
 *   - quantité > stock exploitable → `quantityExceedsStock` ;
 *   - succès → items canoniques `{materielId, materielName, quantity}` avec le
 *     nom courant du catalogue (le nom soumis est ignoré).
 *
 * Chargé par `require(__hooks + "/lib/borrower-loan-validation.js")` DANS le
 * handler : les handlers JSVM sont sérialisés puis rejoués isolément. Sans
 * état mutable. Style local `var`/function conservé par cohérence (goja
 * accepte l'ES2020 courant). Importable tel quel par Vitest (CommonJS).
 */

var MESSAGES = {
  emptyItems: "Aucun matériel dans la demande d'emprunt.",
  invalidItem: "Matériel invalide dans la demande d'emprunt.",
  duplicateItem: "Matériel en double dans la demande d'emprunt.",
  unknownItem: "Matériel inconnu dans le catalogue de l'équipe.",
  invalidQuantity: "Quantité invalide pour {{name}}.",
  outOfStock: "Stock indisponible pour {{name}}.",
  quantityExceedsStock:
    "Quantité demandée supérieure au stock disponible pour {{name}}.",
};

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function messageFor(template, name) {
  return template.replace("{{name}}", name || "");
}

/**
 * @param {*} value
 * @returns {boolean} nombre entier fini
 */
function isInteger(value) {
  return (
    typeof value === "number" && isFinite(value) && Math.floor(value) === value
  );
}

/**
 * Stock exploitable d'un matériel (borné à 0 côté négatif par l'appelant).
 *
 * @param {{quantity?: *, repairQuantity?: *}} materiel
 * @returns {number}
 */
function exploitableStock(materiel) {
  var quantity = Number(materiel && materiel.quantity);
  var repair = Number(materiel && materiel.repairQuantity);
  if (!isFinite(quantity)) quantity = 0;
  if (!isFinite(repair)) repair = 0;
  return quantity - repair;
}

/**
 * Valide une liste de matériels soumise contre le catalogue frais de l'équipe.
 *
 * @param {*} submittedItems liste `{materielId, quantity?}` soumise
 * @param {*} catalogueRaw catalogue frais `{id, name?, quantity?,
 *   repairQuantity?}[]`
 * @returns {{ok: true, items: Array<{materielId: string,
 *     materielName: string, quantity: number}>}
 *   | {ok: false, message: string}}
 */
function validateLoanItems(submittedItems, catalogueRaw) {
  if (!Array.isArray(submittedItems) || submittedItems.length === 0) {
    return { ok: false, message: MESSAGES.emptyItems };
  }
  var catalogue = Array.isArray(catalogueRaw) ? catalogueRaw : [];
  var byId = {};
  for (var c = 0; c < catalogue.length; c++) {
    var entry = catalogue[c];
    if (!entry || typeof entry.id !== "string" || !entry.id) continue;
    byId[entry.id] = {
      name: typeof entry.name === "string" ? entry.name : "",
      stock: exploitableStock(entry),
    };
  }
  var items = [];
  var seen = {};
  for (var i = 0; i < submittedItems.length; i++) {
    var item = submittedItems[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: MESSAGES.invalidItem };
    }
    var materielId = typeof item.materielId === "string" ? item.materielId : "";
    if (!materielId) return { ok: false, message: MESSAGES.invalidItem };
    if (seen[materielId]) {
      return { ok: false, message: MESSAGES.duplicateItem };
    }
    seen[materielId] = true;
    if (!hasOwn(byId, materielId)) {
      return { ok: false, message: MESSAGES.unknownItem };
    }
    var known = byId[materielId];
    var quantity = item.quantity;
    if (!isInteger(quantity) || quantity < 1) {
      return {
        ok: false,
        message: messageFor(MESSAGES.invalidQuantity, known.name),
      };
    }
    if (known.stock <= 0) {
      return {
        ok: false,
        message: messageFor(MESSAGES.outOfStock, known.name),
      };
    }
    if (quantity > known.stock) {
      return {
        ok: false,
        message: messageFor(MESSAGES.quantityExceedsStock, known.name),
      };
    }
    items.push({
      materielId: materielId,
      materielName: known.name,
      quantity: quantity,
    });
  }
  return { ok: true, items: items };
}

// CommonJS export
module.exports = {
  MESSAGES: MESSAGES,
  exploitableStock: exploitableStock,
  validateLoanItems: validateLoanItems,
};

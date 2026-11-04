import { customAlphabet } from "nanoid";

/**
 * Id au format PocketBase — exactement 15 caractères de [a-z0-9] (contrainte
 * serveur stricte : min=max=15, pattern ^[a-z0-9]+$). Transmis comme `id` à
 * create, il devient une clé d'idempotence : PocketBase préserve l'id client
 * et rejette (400 validation_not_unique) un second create portant le même.
 */
export const newPbId = customAlphabet(
  "abcdefghijklmnopqrstuvwxyz0123456789",
  15,
);

const PB_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Id PB **déterministe** : même clé → même id, sur tous les appareils et après
 * rechargement. Réservé aux lignes **dérivées** (projections d'un prêt), où un
 * rejeu doit réécrire la même ligne au lieu d'en créer une seconde — un
 * `upsert` sous cet id est idempotent. Deux accumulateurs FNV-1a 32 bits
 * fournissent les 15 symboles base36 attendus par PocketBase.
 */
export function derivePbId(key: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x85ebca6b) >>> 0;
  }
  let id = "";
  for (let i = 0; i < 15; i++) {
    a = Math.imul(a ^ (i + 0x9e37), 0x01000193) >>> 0;
    b = Math.imul(b ^ a, 0xc2b2ae35) >>> 0;
    id += PB_ID_ALPHABET[((a ^ b) >>> 0) % PB_ID_ALPHABET.length];
  }
  return id;
}

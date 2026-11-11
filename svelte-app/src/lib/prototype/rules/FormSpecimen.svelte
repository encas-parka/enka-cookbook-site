<!--
  SPÉCIMEN 3 — carte de formulaire.

  Question : où se lit la hiérarchie entre les champs et le fond quand tout
  est en base-100 ? Trois réponses :
    plat          — sections séparées par un filet, champs DaisyUI par défaut
    groupes creux — chaque section est un creux base-200, champs base-100
    champs creux  — sections séparées par un filet, champs en base-200
  Le fieldset est rendu avec `bg-inherit` (correctif testé séparément).

  Markup volontairement à plat (label + champ séparés) : sur le pattern
  `label.input > span + input`, c'est l'enveloppe qui porte le fond, et
  recesser l'input interne ne change donc rien.
-->
<script lang="ts">
  import { ChefHat, Save } from "@lucide/svelte";
  import type { FormMode } from "../surfaces/ui";

  interface Props {
    form: FormMode;
  }

  let { form }: Props = $props();

  const input = $derived(`input w-full ${form === "champs" ? "input-recessed" : ""}`);
  const select = $derived(
    `select w-full ${form === "champs" ? "select-recessed" : ""}`,
  );
  const area = $derived(
    `textarea h-24 w-full ${form === "champs" ? "textarea-recessed" : ""}`,
  );

  const section = (first: boolean) =>
    form === "creux"
      ? "bg-base-200 rounded-box p-4 space-y-3"
      : `space-y-3 ${first ? "" : "border-line mt-5 border-t pt-5"}`;
</script>

<div class="border-line bg-base-100 rounded-box border p-5 shadow-sm">
  <div class="flex flex-wrap items-center gap-2">
    <ChefHat class="text-primary size-5 stroke-3" />
    <h2 class="card-title">Nouvelle recette</h2>
    <span class="badge badge-soft badge-primary">brouillon</span>
  </div>

  <div class="mt-4">
    <!-- Identité -->
    <div class={section(true)}>
      <h3
        class="text-base-content/70 text-sm font-semibold uppercase tracking-wide"
      >
        Identité
      </h3>
      <div>
        <label class="mb-1 block text-sm font-medium" for="proto-title">
          Titre
        </label>
        <input
          id="proto-title"
          class={input}
          value="Soupe de courge au lait de coco"
          readonly
        />
      </div>
      <div class="flex flex-wrap gap-3">
        <div class="min-w-40 flex-1">
          <label class="mb-1 block text-sm font-medium" for="proto-type">
            Type
          </label>
          <select id="proto-type" class={select}>
            <option>Plat</option>
            <option>Entrée</option>
            <option>Dessert</option>
          </select>
        </div>
        <div class="min-w-32 flex-1">
          <label class="mb-1 block text-sm font-medium" for="proto-version">
            Version
          </label>
          <input
            id="proto-version"
            class={input}
            value="v2"
            readonly
          />
        </div>
      </div>
    </div>

    <!-- Service -->
    <div class={section(false)}>
      <h3
        class="text-base-content/70 text-sm font-semibold uppercase tracking-wide"
      >
        Service
      </h3>
      <div class="flex flex-wrap gap-3">
        <div class="min-w-32 flex-1">
          <label class="mb-1 block text-sm font-medium" for="proto-covers">
            Couverts
          </label>
          <input
            id="proto-covers"
            class={input}
            type="number"
            value="40"
            readonly
          />
        </div>
        <div class="min-w-40 flex-1">
          <label class="mb-1 block text-sm font-medium" for="proto-season">
            Saison
          </label>
          <select id="proto-season" class={select}>
            <option>Automne</option>
            <option>Hiver</option>
          </select>
        </div>
      </div>
      <label class="flex items-center gap-2">
        <input type="checkbox" class="checkbox checkbox-sm" checked disabled />
        <span class="text-sm">Se sert chaud</span>
      </label>
    </div>

    <!-- Préparation -->
    <div class={section(false)}>
      <fieldset class="fieldset">
        <legend class="fieldset-legend bg-inherit px-1">Préparation</legend>
        <textarea class={area} readonly
          >Suer les oignons, ajouter la courge, mouiller au lait de coco.</textarea
        >
      </fieldset>
      <div>
        <label class="mb-1 block text-sm font-medium" for="proto-tips">
          Astuces
        </label>
        <input
          id="proto-tips"
          class={input}
          value="Servir avec des graines torréfiées"
          readonly
        />
      </div>
    </div>
  </div>

  <div class="border-line mt-5 flex justify-end gap-2 border-t pt-4">
    <button class="btn btn-ghost btn-sm">Annuler</button>
    <button class="btn btn-primary btn-sm">
      <Save class="h-4 w-4" />
      Enregistrer
    </button>
  </div>
</div>

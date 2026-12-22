<script lang="ts">
  import { selectOnFocus } from "$lib/attachments/selectOnFocus.svelte";
  import {
    INGREDIENT_UNIT_OPTIONS,
    isPositiveQuantity,
  } from "./ingredient-fields";

  interface Props {
    quantity: number;
    unit: string;
    /** Verrou de lecture seule (carte en consultation). */
    disabled?: boolean;
    /** Taille des contrôles : compacte dans la carte, normale dans la modale. */
    size?: "sm" | "md";
    /** Focus + sélection de la quantité au montage (modale d'ajout). */
    autofocusQuantity?: boolean;
    /** Entrée dans la quantité ou l'unité (modale d'ajout : valider). */
    onEnter?: () => void;
  }

  let {
    quantity = $bindable(),
    unit = $bindable(),
    disabled = false,
    size = "sm",
    autofocusQuantity = false,
    onEnter,
  }: Props = $props();

  const quantityWarning = $derived(!isPositiveQuantity(quantity));

  function focusQuantity(node: HTMLInputElement) {
    if (!autofocusQuantity) return;
    node.focus();
    node.select();
  }

  function handleUnitChange() {
    if (unit === "au goût") {
      quantity = 1;
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (
      event.key !== "Enter" ||
      event.defaultPrevented ||
      event.isComposing ||
      !onEnter
    ) {
      return;
    }
    event.preventDefault();
    onEnter();
  }

  /**
   * `input[type=number]` n'a pas d'attribut pour refuser les lettres : selon
   * le moteur, le navigateur les bloque ou les laisse saisir (valeur invalide).
   * On filtre donc les touches imprimables (chiffres et séparateur décimal).
   */
  function handleQuantityKeydown(event: KeyboardEvent) {
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key.length === 1 && !/[0-9.,]/.test(event.key)) {
        event.preventDefault();
        return;
      }
    }
    handleKeydown(event);
  }

  /** Collage nettoyé : chiffres et séparateur décimal seulement (virgule → point). */
  function handleQuantityPaste(
    event: ClipboardEvent & { currentTarget: HTMLInputElement },
  ) {
    const pasted = event.clipboardData?.getData("text") ?? "";
    const cleaned = pasted.replace(/,/g, ".").replace(/[^\d.]/g, "");
    // Collage déjà valide : laisser le navigateur l'insérer normalement
    if (cleaned === pasted && cleaned !== "") return;
    event.preventDefault();
    if (cleaned === "") return;
    const input = event.currentTarget;
    input.value = cleaned;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
</script>

<div class="flex flex-wrap items-center gap-2">
  <label
    class={[
      "input w-fit",
      size === "sm" ? "input-sm" : "",
      { "input-warning": quantityWarning },
    ]}
  >
    <span class="label text-base-content/80">Quantité</span>
    <div class="flex items-center gap-1">
      <input
        type="number"
        inputmode="decimal"
        {@attach selectOnFocus}
        {@attach focusQuantity}
        class="w-16"
        bind:value={quantity}
        min="0"
        step="0.1"
        placeholder="0"
        disabled={disabled || unit === "au goût"}
        onkeydown={handleQuantityKeydown}
        onpaste={handleQuantityPaste}
      />
    </div>
  </label>
  <label class={["select w-fit", size === "sm" ? "select-sm" : ""]}>
    <span class="label text-base-content/80">unité</span>
    <select
      bind:value={unit}
      class="text-center"
      {disabled}
      onchange={handleUnitChange}
      onkeydown={handleKeydown}
    >
      {#each INGREDIENT_UNIT_OPTIONS as option (option.value)}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
  </label>
</div>

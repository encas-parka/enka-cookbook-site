<script lang="ts">
  /**
   * Primitive de carte à choix : une case (checkbox ou radio) en-cardée, avec
   * titre, aide optionnelle et ton de sélection. Le label natif enveloppe
   * l'input et les textes (focus et clavier gratuits) ; un snippet `children`
   * s'affiche dans un panneau sous la ligne, hors du label.
   *
   * Contrat contrôlé : `checked` (bindable) + `onchange(checked)`. L'usage radio
   * se fait sans `bind:group` traversant — l'appelant choisit `type="radio"` et
   * reporte l'état dans `checked`, le composant n'impose aucune sémantique de
   * groupe.
   */
  import type { Snippet } from "svelte";

  type Tone = "primary" | "secondary" | "info" | "success" | "warning";
  type ControlType = "checkbox" | "radio";

  interface Props {
    /** Surface du contrôle. `checkbox` par défaut ; `radio` pour un choix exclusif. */
    type?: ControlType;
    /** Ton de sélection. Absent : repos neutre, sélection en primaire. */
    tone?: Tone;
    /** Libellé principal de la carte. */
    title: string;
    /** Aide secondaire sous le titre. */
    hint?: string;
    /** État coché, contrôlé par l'appelant. */
    checked?: boolean;
    /** Carte désactivée : estompée et non interactive. */
    disabled?: boolean;
    /** Panneau optionnel sous la ligne (hors du label). */
    children?: Snippet;
    /** Notifié à chaque bascule, avec le nouvel état. */
    onchange?: (checked: boolean) => void;
  }

  let {
    type = "checkbox",
    tone,
    title,
    hint,
    checked = $bindable(false),
    disabled = false,
    children,
    onchange,
  }: Props = $props();

  // Classes écrites en clair : Tailwind scanne le source, une interpolation du
  // type `bg-${tone}/10` ne serait jamais générée.
  // Le fond neutre de l'input ne vaut qu'au repos : coché, daisyUI peint le
  // contrôle avec le ton, ce qui rend la coche lisible sur la carte tone/10.
  const CHECKED_CLASSES: Record<Tone, string> = {
    primary: "border-primary/40 bg-primary/10 ring-primary/30",
    secondary: "border-secondary/40 bg-secondary/10 ring-secondary/30",
    info: "border-info/40 bg-info/10 ring-info/30",
    success: "border-success/40 bg-success/10 ring-success/30",
    warning: "border-warning/40 bg-warning/10 ring-warning/30",
  };

  const TONED_REST_CLASSES: Record<Tone, string> = {
    primary: "border-primary/20 bg-primary/5",
    secondary: "border-secondary/20 bg-secondary/5",
    info: "border-info/20 bg-info/5",
    success: "border-success/20 bg-success/5",
    warning: "border-warning/20 bg-warning/5",
  };

  const CONTROL_TONE_CLASSES: Record<ControlType, Record<Tone, string>> = {
    checkbox: {
      primary: "checkbox-primary",
      secondary: "checkbox-secondary",
      info: "checkbox-info",
      success: "checkbox-success",
      warning: "checkbox-warning",
    },
    radio: {
      primary: "radio-primary",
      secondary: "radio-secondary",
      info: "radio-info",
      success: "radio-success",
      warning: "radio-warning",
    },
  };

  const stateClasses = $derived.by(() => {
    if (checked) return `${CHECKED_CLASSES[tone ?? "primary"]} ring-2`;
    if (tone) return TONED_REST_CLASSES[tone];
    return "border-base-content/20 bg-base-100";
  });

  const controlToneClass = $derived(
    CONTROL_TONE_CLASSES[type][tone ?? "primary"],
  );

  function handleChange(event: Event) {
    const next = (event.currentTarget as HTMLInputElement).checked;
    checked = next;
    onchange?.(next);
  }
</script>

<div
  class={[
    `rounded-box border shadow-sm transition-colors ${stateClasses}`,
    { "pointer-events-none": disabled, "opacity-50": disabled },
  ]}
  data-role="choice-card"
  data-checked={checked}
  data-tone={tone}
>
  <label
    class="flex items-start gap-3 px-3 py-2 {disabled ? '' : 'cursor-pointer'}"
  >
    <input
      {type}
      class="{type} {controlToneClass} mt-1 {checked ? '' : 'bg-base-100'}"
      {checked}
      {disabled}
      onchange={handleChange}
    />
    <span class="flex flex-col">
      <span class="text-base font-medium">{title}</span>
      {#if hint}
        <span class="text-base-content/60 text-sm">{hint}</span>
      {/if}
    </span>
  </label>

  {#if children}
    <div class="ms-10 px-3 pb-3">
      {@render children()}
    </div>
  {/if}
</div>

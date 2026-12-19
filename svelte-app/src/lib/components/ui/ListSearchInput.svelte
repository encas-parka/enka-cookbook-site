<script lang="ts">
  import { Search, X } from "@lucide/svelte";

  type Size = "md" | "lg";

  interface Props {
    value: string;
    onInput: (value: string) => void;
    placeholder: string;
    /** Nom accessible ; par défaut le placeholder, comme dans le prototype. */
    ariaLabel?: string;
    /** Touches de l'input — ex. Échap pour refermer un slot révélé. */
    onKeydown?: (event: KeyboardEvent) => void;
    /** Désactive le champ et le bouton d'effacement (ex. liste en chargement). */
    disabled?: boolean;
    /**
     * Identifiant de l'input natif, pour un `<label for>` externe.
     * Quand il est fourni, `ariaLabel` n'est pas rendu : le label
     * externe nomme le champ.
     */
    id?: string;
    /**
     * Gabarit : "md" pour les listes et le dock (défaut), "lg" pour une
     * recherche pleine page type documents. "lg" est proscrit dans le
     * dock, dont la hauteur (--dock-h) ne doit pas bouger.
     */
    size?: Size;
    /**
     * Classes additionnelles sur le label racine ; ne pas contredire
     * `size` (ex. pas de `input-lg` ici quand `size` vaut "md").
     */
    class?: string;
  }

  let {
    value,
    onInput,
    placeholder,
    ariaLabel = placeholder,
    onKeydown,
    disabled = false,
    id,
    size = "md",
    class: className = "",
  }: Props = $props();

  // Classes littérales complètes : Tailwind ne génère que les chaînes
  // présentes dans le source, jamais les interpolations dynamiques.
  const SIZE_CLASS: Record<Size, { input: string; icon: string }> = {
    md: { input: "input-md", icon: "size-4" },
    lg: { input: "input-lg", icon: "size-5" },
  };

  const sizeClass = $derived(SIZE_CLASS[size]);
</script>

<label
  class={[
    `input ${sizeClass.input} flex w-full min-w-0 items-center gap-2 ${className}`,
    { "input-disabled": disabled },
  ]}
>
  <Search class="{sizeClass.icon} shrink-0 opacity-50" />
  <input
    type="text"
    class="min-w-0 flex-1"
    {value}
    oninput={(event) => onInput(event.currentTarget.value)}
    {id}
    {disabled}
    {placeholder}
    aria-label={id ? undefined : ariaLabel}
    onkeydown={onKeydown}
  />
  {#if value}
    <button
      type="button"
      class="btn btn-circle btn-ghost btn-sm -me-2 shrink-0"
      {disabled}
      onclick={() => onInput("")}
      aria-label="Effacer la recherche"
      title="Effacer la recherche"
      data-action="clear-search"
    >
      <X class={sizeClass.icon} />
    </button>
  {/if}
</label>

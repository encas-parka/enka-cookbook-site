<script lang="ts">
  import { p } from "$lib/router";
  import type { RecipeScope } from "./fixtures";

  interface Props {
    scope: RecipeScope;
    compact: boolean;
    onScope: (scope: RecipeScope) => void;
  }

  let { scope, compact, onScope }: Props = $props();

  const options: {
    id: RecipeScope;
    label: string;
    href: "/recipe" | "/recipe/my" | "/recipe/my/draft";
  }[] = [
    { id: "all", label: "Tout", href: "/recipe" },
    { id: "mine", label: "Mes recettes", href: "/recipe/my" },
    { id: "drafts", label: "Mes brouillons", href: "/recipe/my/draft" },
  ];
</script>

<nav aria-label="Portée des recettes" class={compact ? "w-full" : ""}>
  <div class="join w-full">
    {#each options as option (option.id)}
      <!-- PROTOTYPE : le href reste réel, la navigation est interceptée pour
           conserver l'état de démonstration. En production, la portée se dérive
           de la route et le preventDefault disparaît. -->
      <a
        class="btn join-item {compact
          ? ''
          : 'btn-sm'} flex-1 whitespace-nowrap {compact
          ? 'px-2'
          : 'px-3'} {scope === option.id
          ? 'btn-secondary'
          : 'btn-secondary btn-outline'}"
        href={p(option.href)}
        aria-current={scope === option.id ? "page" : undefined}
        onclick={(event) => {
          event.preventDefault();
          onScope(option.id);
        }}
      >
        {option.label}
      </a>
    {/each}
  </div>
</nav>

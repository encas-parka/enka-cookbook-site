<script lang="ts">
  let { recipe }: { recipe: { id: string } } = $props();
</script>

<div data-recipe={recipe.id}></div>

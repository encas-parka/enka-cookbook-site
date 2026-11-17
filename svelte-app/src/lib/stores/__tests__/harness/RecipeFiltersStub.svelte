<script lang="ts">
  let { disabled = false }: { disabled?: boolean } = $props();
</script>

<div data-role="recipe-filters" data-disabled={disabled}></div>

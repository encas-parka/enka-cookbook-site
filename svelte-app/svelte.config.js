import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";

/** @type {import("@sveltejs/vite-plugin-svelte").SvelteConfig} */
export default {
  // Consult https://svelte.dev/docs#compile-time-svelte-preprocess
  // for more information about preprocessors
  preprocess: vitePreprocess(),
  // Inspecteur de composants : @sveltejs/vite-devtools-svelte, câblé dans
  // vite.config.ts (l'option `vitePlugin.inspector` est dépréciée et retirée
  // du plugin au prochain majeur).
};

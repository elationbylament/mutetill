import { defineConfig } from "vite";

export default defineConfig({
  // Relative base so the built site works on GitHub Pages project paths.
  base: "./",
  optimizeDeps: {
    // Per @anomaorg/anoma-app-sdk README: arm-bindings locates its WASM
    // binary relative to import.meta.url; Vite dev pre-bundling breaks that.
    exclude: ["@anomaorg/arm-bindings"],
  },
});

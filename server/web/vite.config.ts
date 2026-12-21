import { resolve } from "node:path";
import { defineConfig } from "vite";

// Web-Übersicht: Geräteliste (index.html) und Bildschirm (bildschirm.html), ausgeliefert vom Server aus dist/statisch (nicht dist/web: dort liegt der übersetzte Server-Code).
export default defineConfig({
  root: import.meta.dirname,
  base: "/",
  build: {
    outDir: resolve(import.meta.dirname, "../dist/statisch"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        bildschirm: resolve(import.meta.dirname, "bildschirm.html"),
      },
    },
  },
  optimizeDeps: {
    // Tango lädt Worker/WASM über import.meta.url
    exclude: ["@yume-chan/scrcpy-decoder-tinyh264"],
  },
});

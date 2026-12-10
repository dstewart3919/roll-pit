import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Relative base so the build works from any path: GitHub Pages (/roll-pit/), a CDN folder, or file hosting.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  server: { port: 8080 },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
  },
});

import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: "portfolio",
  base: "./",
  envDir: false,
  publicDir: false,
  plugins: [tailwindcss()],
  build: {
    outDir: "../portfolio-dist",
    emptyOutDir: true,
    sourcemap: false,
    modulePreload: false,
  },
});

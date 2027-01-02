import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const isExtBuild = process.env.VITE_EXT_BUILD === "1";

export default defineConfig({
  base: isExtBuild ? "./" : "/",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: isExtBuild ? "../extensions/scientifica-chrome/app" : "dist",
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/") || id.includes("node_modules/scheduler/")) {
            return "react-vendor";
          }
          if (id.includes("node_modules/pdfjs-dist")) return "pdfjs";
          if (id.includes("node_modules/lucide-react")) return "icons";
        },
      },
    },
  },
});

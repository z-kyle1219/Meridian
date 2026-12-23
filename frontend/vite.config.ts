import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "production" ? "/Meridian/" : "/",
  server: {
    host: "127.0.0.1",
    port: 18141,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:18140" },
    open: false,
    watch: {
      ignored: ["**/.impeccable/**", "**/dist/**", "**/shots/**", "**/.*", "**/.*/**"],
    },
  },
}));

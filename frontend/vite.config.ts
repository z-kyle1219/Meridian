import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = process.env.MERIDIAN_API_ORIGIN || "http://127.0.0.1:18140";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "production" ? "/Meridian/" : "/",
  server: {
    host: "127.0.0.1",
    port: 18141,
    strictPort: true,
    proxy: {
      "/api": apiTarget,
      "/health": apiTarget,
    },
    open: false,
    watch: {
      ignored: ["**/.impeccable/**", "**/dist/**", "**/shots/**", "**/.*", "**/.*/**"],
    },
  },
}));

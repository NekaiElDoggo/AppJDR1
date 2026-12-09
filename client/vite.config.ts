import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// SERVER_URL permet de pointer le proxy vers un autre serveur (port ou machine).
const target = process.env.SERVER_URL || "http://localhost:3001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // ngrok change de sous-domaine à chaque session : on accepte la famille entière.
    allowedHosts: [".ngrok-free.dev", ".ngrok-free.app", ".ngrok.io"],
    proxy: {
      "/api": target,
      "/socket.io": {
        target,
        ws: true,
      },
    },
  },
});

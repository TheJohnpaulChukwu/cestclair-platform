import { defineConfig } from "vite";
export default defineConfig({
  envPrefix: "VITE_PUBLIC_",
  publicDir: false,
  server: { host: "127.0.0.1", strictPort: true },
  preview: { host: "127.0.0.1", strictPort: true },
});

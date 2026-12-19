import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/at-hand/",
  // Shared artwork lives outside website/. Resolve its JSX runtime from this app on Pages.
  resolve: { dedupe: ["react", "react-dom", "lucide-react", "animejs"] },
  plugins: [react()],
});

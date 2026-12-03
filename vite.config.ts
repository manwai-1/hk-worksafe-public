import fs from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { metaDescriptionFromHeader } from "./src/lib/reported";

function metaDescriptionPlugin(): Plugin {
  return {
    name: "hk-worksafe-meta-description",
    transformIndexHtml(html) {
      const content = fs.readFileSync(new URL("./src/content.ts", import.meta.url), "utf8");
      const header = content.match(/export const HEADER_LINE = "([^"]*)";/)?.[1];
      if (!header) return html;
      const description = metaDescriptionFromHeader(header);
      if (!description) return html;
      return html.replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
        `<meta name="description" content="${description}" />`,
      );
    },
  };
}

export default defineConfig({
  base: "/hk-worksafe-public/",
  plugins: [react(), metaDescriptionPlugin()],
  build: {
    chunkSizeWarningLimit: 600,
  },
});

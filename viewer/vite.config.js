import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const DATA_ROOT = path.resolve(__dirname, "../data/processed/tier1");

const MIME_TYPES = {
  ".json": "application/json; charset=utf-8",
  ".f32": "application/octet-stream",
  ".n8": "application/octet-stream",
  ".png": "image/png",
  ".tif": "image/tiff",
};

function serveProcessedDataPlugin() {
  return {
    name: "serve-processed-tier1-data",
    configureServer(server) {
      server.middlewares.use("/data", (req, res, next) => {
        const cleanUrl = (req.url || "").split("?")[0].replace(/^\/+/, "");
        const target = path.resolve(DATA_ROOT, cleanUrl);
        if (!target.startsWith(DATA_ROOT)) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          next();
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
        fs.createReadStream(target).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [serveProcessedDataPlugin()],
  server: {
    port: 5173,
    open: false,
  },
});

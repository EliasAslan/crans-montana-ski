import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";

const DATA_ROOT = path.resolve(__dirname, "../data/processed/tier1");
const AI_RAW_ROOT = path.resolve(__dirname, "../data/raw/ai_assets");
const AI_PROC_ROOT = path.resolve(__dirname, "../data/processed/ai_assets");
const BOB_POC_ROOT = path.resolve(__dirname, "../data/processed/bob_poc");

const MIME_TYPES = {
  ".json": "application/json; charset=utf-8",
  ".f32": "application/octet-stream",
  ".n8": "application/octet-stream",
  ".fbx": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".tif": "image/tiff",
};

function mountStaticDir(server, routePrefix, rootDir) {
  server.middlewares.use(routePrefix, (req, res, next) => {
    const cleanUrl = (req.url || "").split("?")[0].replace(/^\/+/, "");
    const target = path.resolve(rootDir, cleanUrl);
    if (!target.startsWith(rootDir)) {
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
}

function serveProcessedDataPlugin() {
  const attach = (server) => {
    mountStaticDir(server, "/data", DATA_ROOT);
    mountStaticDir(server, "/ai-raw", AI_RAW_ROOT);
    mountStaticDir(server, "/ai-processed", AI_PROC_ROOT);
    mountStaticDir(server, "/bob-poc", BOB_POC_ROOT);
  };
  return {
    name: "serve-processed-tier1-data",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

export default defineConfig({
  plugins: [serveProcessedDataPlugin()],
  server: {
    port: 5173,
    open: false,
  },
});

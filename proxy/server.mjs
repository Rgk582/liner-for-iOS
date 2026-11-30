// Liner iOS stream-resolver proxy (STUB).
// Implements the HTTP contract + CORS so the app wiring can be exercised end to end; the actual
// YouTube extraction (youtubei.js + bgutils PoToken -> progressive AAC url) is left to fill in —
// that is the weekly-rotating piece and lives server-side so it can be hot-patched without
// reshipping the IPA. Until then /resolve returns 501 and the app falls back.
import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 8787);

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*"); // tighten to the Capacitor origin in prod
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    return null;
  }
}

// TODO: implement. Return { url, mime, expiresAt } with a progressive AAC (itag 140/139) URL.
async function resolveTrack(_trackId) {
  return null;
}

const server = createServer(async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  if (req.method !== "POST" || !req.url?.startsWith("/resolve")) {
    return res.writeHead(404).end();
  }
  const body = await readJson(req);
  const trackId = body?.trackId;
  if (typeof trackId !== "string" || !trackId) {
    return res.writeHead(400, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: "trackId required" }));
  }
  const resolved = await resolveTrack(trackId);
  if (!resolved) {
    return res.writeHead(501, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: "extraction not implemented" }));
  }
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(resolved));
});

server.listen(PORT, () => console.log(`liner resolver proxy (stub) on :${PORT}`));

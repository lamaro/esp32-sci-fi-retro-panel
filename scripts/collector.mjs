#!/usr/bin/env node
// Asks every board for /api/status once and stores one row per board in SQLite.
// The Core Pi runs it every minute (systemd timer "panel-collector"); the panel
// reads the history from the same file (src/app/api/history/route.ts).
//
//   HISTORY_DB   path of the SQLite file (default: data/history.db)
//   ESP32_DEVICES, ESP32_API_TOKEN   same as the panel (.env.local)
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

if (!process.env.ESP32_API_TOKEN && existsSync(".env.local")) process.loadEnvFile(".env.local");

const KEEP_DAYS = 30;
const dbPath = process.env.HISTORY_DB || "data/history.db";
const token = process.env.ESP32_API_TOKEN;

// Same id as the panel gives each board (slug() in src/app/api/device/route.ts).
const slug = (name) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "placa";

const boards = (process.env.ESP32_DEVICES || "").split(",").map((entry) => entry.trim()).filter(Boolean)
  .map((entry) => {
    const at = entry.indexOf("=");
    const [name, address] = at > 0 ? [entry.slice(0, at).trim(), entry.slice(at + 1).trim()] : [entry, entry];
    return { id: slug(name), url: `${/^https?:\/\//i.test(address) ? address : `http://${address}`}`.replace(/\/$/, "") };
  });

if (!token || boards.length === 0) {
  console.error("Falta ESP32_DEVICES o ESP32_API_TOKEN.");
  process.exit(1);
}

mkdirSync(dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS samples (
    ts      INTEGER NOT NULL,   -- unix seconds
    device  TEXT    NOT NULL,
    online  INTEGER NOT NULL,   -- 1 answered, 0 no answer
    rssi    INTEGER,            -- dBm
    uptime  INTEGER,            -- seconds since the board booted
    scene   TEXT
  );
  CREATE INDEX IF NOT EXISTS samples_device_ts ON samples (device, ts);
`);

async function poll(board) {
  try {
    const response = await fetch(`${board.url}/api/status`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { online: 0 };
    const data = await response.json();
    const int = (value) => (Number.isFinite(value) ? Math.round(value) : null);
    return { online: 1, rssi: int(data.rssi), uptime: int(data.uptime), scene: typeof data.scene === "string" ? data.scene.slice(0, 20) : null };
  } catch {
    return { online: 0 };
  }
}

const ts = Math.floor(Date.now() / 1000);
const results = await Promise.all(boards.map(async (board) => [board.id, await poll(board)]));
const insert = db.prepare("INSERT INTO samples (ts, device, online, rssi, uptime, scene) VALUES (?, ?, ?, ?, ?, ?)");
for (const [device, s] of results) insert.run(ts, device, s.online, s.rssi ?? null, s.uptime ?? null, s.scene ?? null);
db.prepare("DELETE FROM samples WHERE ts < ?").run(ts - KEEP_DAYS * 86400);
db.close();

console.log(results.map(([device, s]) => `${device}: ${s.online ? `${s.rssi} dBm` : "sin respuesta"}`).join(" · "));

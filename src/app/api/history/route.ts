import { DatabaseSync } from "node:sqlite";
import type { NextRequest } from "next/server";

// Reads what scripts/collector.mjs logs every minute (on the Core Pi) and returns it
// in about 144 buckets: average signal and how much of each bucket the board answered.

const RANGES = { "24h": 24 * 3600, "7d": 7 * 86400 } as const;
const BUCKETS = 144;

type Row = { bucket: number; n: number; up: number; rssi: number | null };

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function GET(request: NextRequest) {
  // Use request-time data so the response isn't frozen at build time.
  request.headers.get("host");
  const params = request.nextUrl.searchParams;
  const device = (params.get("device") ?? "").slice(0, 40);
  const range = params.get("range") === "7d" ? "7d" : "24h";
  const dbPath = process.env.HISTORY_DB || "data/history.db";
  if (!device) return json({ message: "Falta la placa." }, 400);

  const span = RANGES[range];
  const step = span / BUCKETS;
  const now = Math.floor(Date.now() / 1000);
  const from = now - span;

  let db: DatabaseSync;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return json({ range, available: false, points: [], message: "Todavía no hay historial: lo junta la Pi cada minuto." });
  }
  try {
    const rows = db.prepare(`
      SELECT CAST((ts - ?) / ? AS INTEGER) AS bucket, COUNT(*) AS n, SUM(online) AS up,
             AVG(CASE WHEN online = 1 THEN rssi END) AS rssi
      FROM samples WHERE device = ? AND ts >= ?
      GROUP BY bucket ORDER BY bucket`).all(from, step, device, from) as Row[];
    const totals = db.prepare(`
      SELECT COUNT(*) AS n, SUM(online) AS up, AVG(CASE WHEN online = 1 THEN rssi END) AS avg,
             MIN(CASE WHEN online = 1 THEN rssi END) AS worst, MIN(ts) AS first
      FROM samples WHERE device = ? AND ts >= ?`).get(device, from) as { n: number; up: number | null; avg: number | null; worst: number | null; first: number | null };
    // A reboot shows as uptime going down between two answers in a row.
    const reboots = db.prepare(`
      SELECT COUNT(*) AS n FROM (
        SELECT uptime, LAG(uptime) OVER (ORDER BY ts) AS prev FROM samples
        WHERE device = ? AND ts >= ? AND online = 1 AND uptime IS NOT NULL
      ) WHERE uptime < prev`).get(device, from) as { n: number };

    return json({
      range,
      available: true,
      from,
      to: now,
      buckets: BUCKETS,
      points: rows.map((row) => ({ i: row.bucket, up: row.n ? row.up / row.n : 0, rssi: row.rssi === null ? null : Math.round(row.rssi) })),
      samples: totals.n,
      since: totals.first,
      uptime: totals.n ? (totals.up ?? 0) / totals.n : null,
      avg: totals.avg === null ? null : Math.round(totals.avg),
      worst: totals.worst,
      reboots: reboots.n,
    });
  } finally {
    db.close();
  }
}

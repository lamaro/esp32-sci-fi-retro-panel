"use client";

import { useEffect, useState } from "react";

import { signal } from "./screen-preview";

type Point = { i: number; up: number; rssi: number | null };
type History = {
  available: boolean;
  message?: string;
  from?: number;
  buckets?: number;
  points: Point[];
  samples?: number;
  since?: number | null;
  uptime?: number | null;
  avg?: number | null;
  worst?: number | null;
  reboots?: number;
};
type Range = "24h" | "7d";

// Chart scale in dBm: the board's own thresholds (signal()) sit inside it.
const TOP = -40;
const BOTTOM = -90;
const W = 720;
const H = 120;
const STRIP = 6;   // the answered / no answer strip under the line

const y = (rssi: number) => ((TOP - Math.max(BOTTOM, Math.min(TOP, rssi))) / (TOP - BOTTOM)) * H;

function when(seconds: number, range: Range) {
  const options: Intl.DateTimeFormatOptions = range === "7d"
    ? { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  return new Intl.DateTimeFormat("es-AR", options).format(new Date(seconds * 1000));
}

export function HistoryCard({ device, name }: { device?: string; name: string }) {
  const [range, setRange] = useState<Range>("24h");
  const [data, setData] = useState<History | null>(null);

  useEffect(() => {
    if (!device) return;
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch(`/api/history?device=${encodeURIComponent(device)}&range=${range}`, { cache: "no-store" });
        const result = (await response.json()) as History;
        if (alive) setData(result);
      } catch {
        if (alive) setData({ available: false, points: [], message: "No se pudo leer el historial." });
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [device, range]);

  const buckets = data?.buckets ?? 144;
  const step = W / buckets;
  const span = range === "7d" ? 7 * 86400 : 86400;
  const bucketTime = (i: number) => (data?.from ?? 0) + (i + 0.5) * (span / buckets);

  // The signal line, broken wherever the board did not answer.
  const segments: string[] = [];
  let current = "";
  let last = -2;
  for (const p of data?.points ?? []) {
    if (p.rssi === null) { last = -2; continue; }
    const point = `${(p.i * step + step / 2).toFixed(1)},${y(p.rssi).toFixed(1)}`;
    if (p.i !== last + 1 && current) { segments.push(current); current = ""; }
    current += current ? ` L${point}` : `M${point}`;
    last = p.i;
  }
  if (current) segments.push(current);

  const hasData = Boolean(data?.available && data.samples);
  const answered = data?.uptime === null || data?.uptime === undefined ? "—" : `${Math.round(data.uptime * 100)}%`;
  const short = hasData && data?.since && data.from !== undefined && data.since > data.from + 600;

  return (
    <section className="history" aria-labelledby="history-title">
      <div className="history-head">
        <h2 className="eyebrow" id="history-title"><span className="dot" data-up="true" aria-hidden="true" />Señal Wi-Fi</h2>
        <div className="seg seg-small" role="radiogroup" aria-label="Período">
          {(["24h", "7d"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={range === value} onClick={() => setRange(value)}>
              {value === "24h" ? "24 h" : "7 días"}
            </button>
          ))}
        </div>
      </div>

      {hasData ? (
        <div className="history-body">
          <dl className="history-stats">
            <div><dt>Media</dt><dd><span className="mono">{data?.avg ?? "—"} dBm</span>{data?.avg != null && <small>{signal(data.avg).word}</small>}</dd></div>
            <div><dt>Peor</dt><dd><span className="mono">{data?.worst ?? "—"} dBm</span>{data?.worst != null && <small>{signal(data.worst).word}</small>}</dd></div>
            <div><dt>Respondió</dt><dd><span className="mono">{answered}</span><small>de las consultas</small></dd></div>
            <div><dt>Reinicios</dt><dd><span className="mono">{data?.reboots ?? 0}</span><small>{data?.reboots === 1 ? "vez" : "veces"}</small></dd></div>
          </dl>

          <figure className="history-chart">
            <svg viewBox={`0 0 ${W} ${H + STRIP + 4}`} preserveAspectRatio="none" role="img"
              aria-label={`Señal de ${name}: media ${data?.avg ?? "—"} dBm, peor ${data?.worst ?? "—"} dBm, respondió ${answered}.`}>
              {[-60, -75].map((level) => (
                <line key={level} x1="0" x2={W} y1={y(level)} y2={y(level)} className="history-guide" vectorEffect="non-scaling-stroke" />
              ))}
              {segments.map((d, i) => <path key={i} d={d} className="history-line" vectorEffect="non-scaling-stroke" />)}
              {(data?.points ?? []).map((p) => (
                <rect key={p.i} x={p.i * step} y={H + 4} width={Math.max(step - 0.5, 0.5)} height={STRIP}
                  className={p.up >= 0.99 ? "history-up" : p.up > 0 ? "history-some" : "history-down"}>
                  <title>{`${when(bucketTime(p.i), range)} · ${p.rssi === null ? "sin respuesta" : `${p.rssi} dBm`}${p.up < 0.99 ? ` · respondió ${Math.round(p.up * 100)}%` : ""}`}</title>
                </rect>
              ))}
            </svg>
            <div className="history-axis mono" aria-hidden="true">
              <span>{data?.from ? when(data.from, range) : ""}</span>
              <span className="history-legend"><i className="history-up" /> respondió <i className="history-down" /> sin respuesta · líneas: -60 y -75 dBm</span>
              <span>ahora</span>
            </div>
            {short && <figcaption className="help">Registra desde {when(data!.since!, range)}: la Pi consulta cada minuto.</figcaption>}
          </figure>
        </div>
      ) : (
        <p className="help">{data?.message ?? (data ? "Todavía no hay datos de esta placa: la Pi la consulta cada minuto." : "Cargando historial…")}</p>
      )}
    </section>
  );
}

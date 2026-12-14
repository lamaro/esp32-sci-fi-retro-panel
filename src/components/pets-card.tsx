"use client";

import { useEffect, useState } from "react";

import type { PetSkin } from "./pet-data";

type Friend = { device: string; name: string; affinity: number; talks: number; level: string; facts: string[]; last: string; lastAt: string | null; pending: string };
type Pet = { device: string; skin: PetSkin; name: string; board: string; awake: boolean; lastSeen: number | null; mood: string | null; thoughts: string[]; friends: Friend[] };
type Talk = { ts: number; topic: string; lines: { device: string; name: string; text: string }[] };
type Ai = { on: boolean; every: number; configured: boolean; nextAt: number | null };
type Usage = { used: number; limit: number; perTalk: number; enough: boolean; freeAt: number | null };
type Live = { running: boolean; topic: string; names: string[]; lines: { device: string; name: string; text: string }[]; error: string | null; stopping: boolean };

const EVERY = [30, 60, 120];
const hhmm = (seconds: number) => new Intl.DateTimeFormat("es-AR", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(seconds * 1000));
const clock = (seconds: number) => new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(seconds * 1000));

// Quiénes viven en cada placa, cómo se llevan, qué aprendieron una de la otra,
// y el botón que las pone a charlar con IA.
export function PetsCard() {
  const [pets, setPets] = useState<Pet[]>([]);
  const [talks, setTalks] = useState<Talk[]>([]);
  const [ai, setAi] = useState<Ai | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [quota, setQuota] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);

  // Mientras charlan se actualiza seguido, para ir viendo cada frase.
  const running = live?.running === true;
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/pets", { cache: "no-store" });
        const data = (await response.json()) as { pets: Pet[]; talks: Talk[]; ai: Ai; live: Live | null; usage: Usage };
        if (alive) { setPets(data.pets ?? []); setTalks(data.talks ?? []); setAi(data.ai ?? null); setLive(data.live ?? null); setQuota(data.usage ?? null); }
      } catch { /* el panel vuelve a probar en un rato */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), running ? 2500 : 20000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [running, tick]);

  async function post(body: object) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/device", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(result.message ?? "No se pudo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de conexión.");
    } finally {
      setBusy(false);
      setTick((t) => t + 1);
    }
  }

  if (pets.length < 2) return null;
  const [a, b] = pets;
  const ab = a.friends.find((f) => f.device === b.device);
  const ba = b.friends.find((f) => f.device === a.device);
  const shown = live?.lines.length ? live : null;
  const last = talks[0];
  const pending = ab?.pending || ba?.pending;
  const status = !ai?.configured
    ? "Falta GROQ_API_KEY en el Núcleo."
    : running
      ? live?.stopping ? "Cortando la charla…" : "Charlando ahora en las placas."
      : quota && !quota.enough
        ? `Se está por terminar el cupo diario de Groq${quota.freeAt ? `: vuelven a charlar cerca de las ${clock(quota.freeAt)}` : ""}.`
        : ai.on
        ? `Charlan solas cada ${ai.every < 60 ? `${ai.every} min` : ai.every === 60 ? "hora" : `${ai.every / 60} horas`}, de 9 a 23${ai.nextAt ? `; la próxima, cerca de las ${clock(ai.nextAt)}` : ""}.`
        : "Apagada: cada una vive sola en su placa, sin IA.";

  return (
    <section className="pets" aria-labelledby="pets-title">
      <div className="pets-head">
        <h2 className="eyebrow" id="pets-title"><span className="dot" data-up="true" aria-hidden="true" />Mascotas</h2>
        <div className="pets-ai">
          <button type="button" className={ai?.on ? "primary" : "ghost"} aria-pressed={ai?.on === true}
            disabled={busy || !ai?.configured} onClick={() => void post({ action: "pets-ai", on: !ai?.on })}>
            {ai?.on ? "Charla con IA: prendida" : "Charla con IA: apagada"}
          </button>
          {ai?.on && (
            <div className="seg seg-small" role="radiogroup" aria-label="Cada cuánto charlan">
              {EVERY.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={ai.every === m} disabled={busy}
                  onClick={() => void post({ action: "pets-ai", every: m })}>{m < 60 ? `${m} min` : `${m / 60} h`}</button>
              ))}
            </div>
          )}
          <button type="button" className="ghost" disabled={busy || running || !ai?.configured || quota?.enough === false}
            onClick={() => void post({ action: "converse" })}>{running ? "Charlando…" : "Charlar ahora"}</button>
        </div>
      </div>
      <p className={error ? "help error" : "help"} role="status">{error ?? status}</p>
      {quota && <Quota quota={quota} />}

      {shown ? (
        <div className="pets-talk" aria-live="polite">
          <p className="help">{running ? "En vivo" : "Recién"}{shown.topic && <> · <span className="pets-topic">{shown.topic}</span></>}</p>
          <ol>
            {shown.lines.map((line, i) => <li key={i}><b>{line.name}</b> {line.text}</li>)}
            {running && <li className="pets-typing" aria-label="Pensando qué contestar"><span /><span /><span /></li>}
          </ol>
          {live?.error && <p className="help error">{live.error}</p>}
        </div>
      ) : running ? (
        <div className="pets-talk"><p className="help">Eligiendo de qué hablar…</p></div>
      ) : live?.error ? (
        <p className="help error">{live.error}</p>
      ) : null}

      <div className="pets-grid">
        <PetColumn pet={a} about={ab} other={b.name} />
        <div className="pets-bond">
          <Bond label={`${a.name} → ${b.name}`} friend={ab} />
          <Bond label={`${b.name} → ${a.name}`} friend={ba} />
          {pending && <p className="pet-pending"><span>Discusión pendiente</span>{pending}</p>}
        </div>
        <PetColumn pet={b} about={ba} other={a.name} />
      </div>

      {!shown && last && (
        <div className="pets-talk">
          <p className="help">Última charla · <span className="mono">{hhmm(last.ts)}</span>{last.topic && <> · <span className="pets-topic">{last.topic}</span></>}</p>
          <ol>
            {last.lines.map((line, i) => <li key={i}><b>{line.name}</b> {line.text}</li>)}
          </ol>
        </div>
      )}
    </section>
  );
}

// Cuánto del cupo diario de Groq se gastó en las últimas 24 horas.
function Quota({ quota }: { quota: Usage }) {
  const share = Math.min(1, quota.used / quota.limit);
  const left = Math.max(0, Math.floor((quota.limit - quota.used) / quota.perTalk));
  const k = (n: number) => `${Math.round(n / 1000)} mil`;
  return (
    <div className="pets-quota">
      <div className="bond-bar" role="meter" aria-valuemin={0} aria-valuemax={quota.limit} aria-valuenow={quota.used} aria-label="Tokens de Groq usados en las últimas 24 horas">
        <span style={{ left: 0, width: `${share * 100}%` }} data-bad={share > 0.85 || undefined} />
      </div>
      <p className="help">Groq, últimas 24 h: <span className="mono">{k(quota.used)}</span> de <span className="mono">{k(quota.limit)}</span> tokens · alcanza para {left === 1 ? "1 charla más" : `${left} charlas más`}</p>
    </div>
  );
}

function PetColumn({ pet, about, other }: { pet: Pet; about?: Friend; other: string }) {
  return (
    <div className="pet-col">
      <p className="pet-name">
        {pet.name} <span className="pet-board">en {pet.board}</span>
      </p>
      <p className="pet-state">
        <span className="dot" data-up={String(pet.awake)} aria-hidden="true" />
        {pet.awake ? "Despierto" : "Durmiendo"}{pet.mood && <> · {pet.mood}</>}
      </p>
      {pet.thoughts.length > 0 && (
        <>
          <p className="pet-label">Lo que piensa</p>
          <ul className="pet-facts">{pet.thoughts.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </>
      )}
      <p className="pet-label">Lo que sabe de {other}</p>
      {about?.facts.length
        ? <ul className="pet-facts">{about.facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul>
        : <p className="help">{about?.talks ? "Nada todavía." : "Todavía no se conocen."}</p>}
      {about?.last && <p className="pet-last">“{about.last}”</p>}
    </div>
  );
}

function Bond({ label, friend }: { label: string; friend?: Friend }) {
  const value = friend?.affinity ?? 0;
  const left = value < 0 ? 50 + value / 2 : 50;
  const width = Math.abs(value) / 2;
  return (
    <div className="bond">
      <p className="bond-label">{label}</p>
      <div className="bond-bar" role="meter" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={value} aria-label={label}>
        <span style={{ left: `${left}%`, width: `${width}%` }} data-bad={value < 0 || undefined} />
      </div>
      <p className="bond-level">{friend ? friend.level : "no se conocen"} <span className="mono">{friend ? `${value > 0 ? "+" : ""}${value}` : ""}</span></p>
    </div>
  );
}

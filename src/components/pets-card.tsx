"use client";

import { useEffect, useState } from "react";

import type { PetSkin } from "./pet-data";

type Friend = { device: string; name: string; affinity: number; talks: number; level: string; facts: string[]; last: string; lastAt: string | null };
type Pet = { device: string; skin: PetSkin; name: string; board: string; awake: boolean; lastSeen: number | null; mood: string | null; friends: Friend[] };
type Talk = { ts: number; lines: { device: string; name: string; text: string }[] };

const hhmm = (seconds: number) => new Intl.DateTimeFormat("es-AR", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(seconds * 1000));

// Quiénes viven en cada placa, cómo se llevan y qué aprendieron una de la otra.
export function PetsCard() {
  const [pets, setPets] = useState<Pet[]>([]);
  const [talks, setTalks] = useState<Talk[]>([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch("/api/pets", { cache: "no-store" });
        const data = (await response.json()) as { pets: Pet[]; talks: Talk[] };
        if (alive) { setPets(data.pets ?? []); setTalks(data.talks ?? []); }
      } catch { /* el panel vuelve a probar en un rato */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  if (pets.length < 2) return null;
  const [a, b] = pets;
  const ab = a.friends.find((f) => f.device === b.device);
  const ba = b.friends.find((f) => f.device === a.device);
  const last = talks[0];

  return (
    <section className="pets" aria-labelledby="pets-title">
      <h2 className="eyebrow" id="pets-title"><span className="dot" data-up="true" aria-hidden="true" />Mascotas</h2>
      <div className="pets-grid">
        <PetColumn pet={a} about={ab} other={b.name} />
        <div className="pets-bond">
          <Bond label={`${a.name} → ${b.name}`} friend={ab} />
          <Bond label={`${b.name} → ${a.name}`} friend={ba} />
        </div>
        <PetColumn pet={b} about={ba} other={a.name} />
      </div>
      {last && (
        <div className="pets-talk">
          <p className="help">Última charla · <span className="mono">{hhmm(last.ts)}</span></p>
          <ol>
            {last.lines.map((line, i) => (
              <li key={i}><b>{line.name}</b> {line.text}</li>
            ))}
          </ol>
        </div>
      )}
    </section>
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


// Lo que cada mascota sabe y siente: quién es, cómo está y qué piensa de las otras.
// Es el mismo JSON que más adelante va a guardar cada placa en su memoria (pet.json,
// unos 2 KB); la Pi guarda una copia y el historial completo de las charlas.
import { DatabaseSync } from "node:sqlite";

import { isSkin, PET_NAMES, type PetSkin } from "@/components/pet-data";

export const FACTS_MAX = 8;       // cosas que recuerda de cada amigo
export const AFFINITY_MAX = 100;  // -100 se odian, 0 recién se conocen, 100 inseparables

export type FriendMemory = {
  name: string;          // nombre de la otra mascota
  skin: PetSkin;
  board: string;         // la placa donde vive
  affinity: number;
  talks: number;         // charlas que tuvieron
  facts: string[];       // lo que aprendió del otro, lo más nuevo al final
  last: string;          // resumen de la última charla, desde su punto de vista
  lastAt: string | null; // ISO
  pending?: string;      // una discusión que quedó sin resolver con el amigo
};

export type PetMemory = {
  v: 1;
  skin: PetSkin;
  name: string;
  board: string;
  mood: string;          // una palabra: contento, aburrido, ofendido...
  friends: Record<string, FriendMemory>;   // por id de placa
  thoughts?: string[];   // conclusiones propias que sacó de las charlas, lo más nuevo al final
  recent?: string[];     // de qué hablaron las últimas veces, para no repetir
};

export const THOUGHTS_MAX = 4;
export const RECENT_MAX = 8;

// ESP32_PETS="Consola=alien,Prototipo=human": qué mascota vive en cada placa.
export function homeSkins(): Record<string, PetSkin> {
  const out: Record<string, PetSkin> = {};
  for (const entry of (process.env.ESP32_PETS ?? "").split(",")) {
    const [board, skin] = entry.split("=").map((s) => s?.trim());
    if (board && isSkin(skin)) out[slugOf(board)] = skin;
  }
  return out;
}

const slugOf = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "placa";

export function relationLevel(friend: FriendMemory | undefined) {
  if (!friend || friend.talks === 0) return "no se conocen";
  const a = friend.affinity;
  if (a <= -40) return "se llevan muy mal";
  if (a <= -12) return "se llevan mal";
  if (friend.talks < 3 && a < 25) return "se están conociendo";
  if (a < 12) return "conocidos";
  if (a < 40) return "amigos";
  if (a < 70) return "muy amigos";
  return "inseparables";
}

let db: DatabaseSync | null = null;
function open() {
  if (db) return db;
  db = new DatabaseSync(process.env.HISTORY_DB || "data/history.db");
  db.exec(`
    CREATE TABLE IF NOT EXISTS pet_memory (device TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pet_talks (ts INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, lines TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pet_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pet_usage (ts INTEGER NOT NULL, tokens INTEGER NOT NULL);
  `);
  try { db.exec("ALTER TABLE pet_talks ADD COLUMN topic TEXT"); } catch { /* ya existe */ }
  return db;
}

export function newMemory(skin: PetSkin, board: string): PetMemory {
  return { v: 1, skin, name: PET_NAMES[skin], board, mood: "curioso", friends: {} };
}

export function loadMemory(device: string, skin: PetSkin, board: string): PetMemory {
  try {
    const row = open().prepare("SELECT json FROM pet_memory WHERE device = ?").get(device) as { json: string } | undefined;
    const memory = row ? (JSON.parse(row.json) as PetMemory) : null;
    // Si cambió la mascota de la placa, empieza de cero.
    if (memory && memory.v === 1 && memory.skin === skin) return { ...memory, board };
  } catch (error) {
    console.error("pet memory", error);
  }
  return newMemory(skin, board);
}

export function saveMemory(device: string, memory: PetMemory) {
  open().prepare("INSERT INTO pet_memory (device, json, updated) VALUES (?, ?, ?) ON CONFLICT(device) DO UPDATE SET json = excluded.json, updated = excluded.updated")
    .run(device, JSON.stringify(memory), Math.floor(Date.now() / 1000));
}

export function allMemories(): Record<string, PetMemory> {
  try {
    const rows = open().prepare("SELECT device, json FROM pet_memory").all() as { device: string; json: string }[];
    return Object.fromEntries(rows.map((r) => [r.device, JSON.parse(r.json) as PetMemory]));
  } catch {
    return {};
  }
}

export type TalkLine = { device: string; name: string; text: string; face: string };

export function saveTalk(a: string, b: string, lines: TalkLine[], topic = "") {
  open().prepare("INSERT INTO pet_talks (ts, a, b, lines, topic) VALUES (?, ?, ?, ?, ?)").run(Math.floor(Date.now() / 1000), a, b, JSON.stringify(lines), topic);
}

export function recentTalks(limit = 5): { ts: number; topic: string; lines: TalkLine[] }[] {
  try {
    const rows = open().prepare("SELECT ts, topic, lines FROM pet_talks ORDER BY ts DESC LIMIT ?").all(limit) as { ts: number; topic: string | null; lines: string }[];
    return rows.map((r) => ({ ts: r.ts, topic: r.topic ?? "", lines: JSON.parse(r.lines) as TalkLine[] }));
  } catch {
    return [];
  }
}

// El modo "charla con IA": si está prendido, las mascotas charlan solas cada tantos minutos.
export type AiMode = { on: boolean; every: number };
// Cada charla gasta unos 13 mil tokens de Groq: con el plan gratis, cada hora es lo razonable.
export const AI_EVERY = [30, 60, 120] as const;

export function aiMode(): AiMode {
  try {
    const row = open().prepare("SELECT value FROM pet_settings WHERE key = 'ai'").get() as { value: string } | undefined;
    const saved = row ? (JSON.parse(row.value) as Partial<AiMode>) : {};
    const every = AI_EVERY.includes(saved.every as (typeof AI_EVERY)[number]) ? saved.every! : 60;
    return { on: saved.on === true, every };
  } catch {
    return { on: false, every: 60 };
  }
}

export function setAiMode(mode: AiMode) {
  open().prepare("INSERT INTO pet_settings (key, value) VALUES ('ai', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(mode));
}

// Cupo diario de Groq para las charlas entre mascotas (plan gratis: 200 mil tokens por día
// con openai/gpt-oss-120b). Se cuenta en las últimas 24 horas, que es lo más prudente.
export const DAILY_TOKENS = Number(process.env.GROQ_DAILY_TOKENS) || 200000;
export const TALK_TOKENS = 15000;   // lo que gasta una charla, con un poco de margen
const DAY = 86400;

export function saveUsage(tokens: number) {
  if (tokens > 0) open().prepare("INSERT INTO pet_usage (ts, tokens) VALUES (?, ?)").run(Math.floor(Date.now() / 1000), tokens);
}

// Cuánto se gastó en las últimas 24 h y, si no alcanza para otra charla, cuándo vuelve a alcanzar.
export function usage() {
  const now = Math.floor(Date.now() / 1000);
  let rows: { ts: number; tokens: number }[] = [];
  try {
    rows = open().prepare("SELECT ts, tokens FROM pet_usage WHERE ts > ? ORDER BY ts").all(now - DAY) as typeof rows;
  } catch { /* sin datos */ }
  const used = rows.reduce((sum, r) => sum + r.tokens, 0);
  let freeAt: number | null = null;
  if (used + TALK_TOKENS > DAILY_TOKENS) {
    let left = used;
    for (const r of rows) {
      left -= r.tokens;
      if (left + TALK_TOKENS <= DAILY_TOKENS) { freeAt = r.ts + DAY; break; }
    }
  }
  return { used, limit: DAILY_TOKENS, perTalk: TALK_TOKENS, enough: freeAt === null, freeAt };
}

export function lastTalkAt(): number | null {
  try {
    const row = open().prepare("SELECT MAX(ts) AS ts FROM pet_talks").get() as { ts: number | null } | undefined;
    return row?.ts ?? null;
  } catch {
    return null;
  }
}

// Cuándo respondió la placa por última vez (lo anota scripts/collector.mjs cada minuto).
export function lastSeen(device: string): number | null {
  try {
    const row = open().prepare("SELECT MAX(ts) AS ts FROM samples WHERE device = ? AND online = 1").get(device) as { ts: number | null } | undefined;
    return row?.ts ?? null;
  } catch {
    return null;
  }
}

// Lo que la mascota tiene presente al hablar con un amigo, en una línea para el prompt.
// Pocos datos y los más nuevos: si recibe todo, termina hablando siempre de lo mismo.
export function memoryContext(memory: PetMemory, friendId: string, friendName: string) {
  const friend = memory.friends[friendId];
  const parts = [`Tu ánimo: ${memory.mood}.`];
  if (!friend || friend.talks === 0) {
    parts.push(`Todavía no conocés a ${friendName}: es la primera vez que hablan.`);
  } else {
    parts.push(`Con ${friendName} ${relationLevel(friend)} (afinidad ${friend.affinity} de -100 a 100, ${friend.talks} charlas).`);
    if (friend.facts.length) parts.push(`Algo que sabés de ${friendName} (usalo solo si viene al caso): ${friend.facts.slice(-3).join("; ")}.`);
    if (friend.last) parts.push(`La última vez (${since(friend.lastAt)}): ${friend.last}`);
    if (friend.pending) parts.push(`Les quedó una discusión pendiente: ${friend.pending}`);
  }
  if (memory.thoughts?.length) parts.push(`Cosas que pensás vos: ${memory.thoughts.slice(-3).join("; ")}.`);
  return parts.join(" ");
}

// Para charlar con la persona: su ánimo y cómo se lleva con cada amigo.
export function selfContext(memory: PetMemory) {
  const friends = Object.values(memory.friends).filter((f) => f.talks > 0)
    .map((f) => `Con ${f.name} (vive en la placa "${f.board}") ${relationLevel(f)}${f.last ? `; la última vez: ${f.last}` : ""}.`);
  return [`Tu ánimo: ${memory.mood}.`, ...friends].join(" ");
}

function since(iso: string | null) {
  if (!iso) return "hace un tiempo";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `hace ${hours} h` : `hace ${Math.round(hours / 24)} días`;
}

// Dos frases dicen lo mismo si comparten la mayoría de las palabras con contenido.
const words = (text: string) => new Set(text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w.length > 3));
export function similar(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.min(x.size, y.size) >= 0.5;
}

// Agrega sin repetir: si ya había algo parecido, queda la versión nueva al final.
function addUnique(list: string[], items: string[], max: number) {
  let out = [...list];
  for (const item of items) out = [...out.filter((old) => !similar(old, item)), item];
  // Limpia también repeticiones viejas.
  out = out.filter((item, i) => !out.slice(i + 1).some((later) => similar(item, later)));
  return out.slice(-max);
}

// Suma lo que la mascota pensó después de la charla a su memoria del amigo.
export function remember(memory: PetMemory, friendId: string, friend: { name: string; skin: PetSkin; board: string },
  r: { delta: number; facts: string[]; mood: string; summary: string; thought?: string; pending?: string; topic?: string }): PetMemory {
  const old = memory.friends[friendId];
  const known = old && old.skin === friend.skin ? old : null;
  return {
    ...memory,
    mood: r.mood || memory.mood,
    thoughts: addUnique(memory.thoughts ?? [], r.thought ? [r.thought] : [], THOUGHTS_MAX),
    recent: [...(memory.recent ?? []), ...(r.topic ? [r.topic] : [])].slice(-RECENT_MAX),
    friends: {
      ...memory.friends,
      [friendId]: {
        ...friend,
        affinity: Math.max(-AFFINITY_MAX, Math.min(AFFINITY_MAX, (known?.affinity ?? 0) + r.delta)),
        talks: (known?.talks ?? 0) + 1,
        facts: addUnique(known?.facts ?? [], r.facts, FACTS_MAX),
        last: r.summary || known?.last || "",
        lastAt: new Date().toISOString(),
        pending: r.pending || undefined,
      },
    },
  };
}

// La charla que está pasando ahora entre las mascotas, para que el panel la siga en vivo.
// Vive en globalThis porque cada ruta de Next puede cargar su propia copia de este módulo.
import type { PetFace, PetSkin } from "@/components/pet-data";

export type LiveLine = { device: string; name: string; skin: PetSkin; face: PetFace; text: string };
export type LiveTalk = {
  running: boolean;
  topic: string;
  names: string[];
  lines: LiveLine[];
  startedAt: number;
  endedAt: number | null;
  stop: boolean;          // se pidió cortarla: termina después de la frase que está diciendo
  error: string | null;
};

const store = globalThis as typeof globalThis & { __petLive?: LiveTalk | null };

export const liveTalk = () => store.__petLive ?? null;
export const isTalking = () => store.__petLive?.running === true;

export function startLive(names: string[]): LiveTalk {
  store.__petLive = { running: true, topic: "", names, lines: [], startedAt: Date.now(), endedAt: null, stop: false, error: null };
  return store.__petLive;
}

export function stopLive() {
  if (store.__petLive?.running) store.__petLive.stop = true;
}

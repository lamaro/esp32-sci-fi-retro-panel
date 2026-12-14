// La mascota de la escena "pet": personajes, caras y sprites.
// Copia de pet_ui.py en el firmware; si cambia allá, cambia acá.

export const PET_FACES = ["neutral", "happy", "sad", "sleepy", "surprised", "angry", "love", "thinking"] as const;
export const PET_SKINS = ["alien", "human", "face"] as const;
export type PetFace = (typeof PET_FACES)[number];
export type PetSkin = (typeof PET_SKINS)[number];
export type PetState = { skin: PetSkin; face: PetFace; say: string };

export const FACE_LABELS: Record<PetFace, string> = {
  neutral: "Neutral", happy: "Contento", sad: "Triste", sleepy: "Dormido",
  surprised: "Sorprendido", angry: "Enojado", love: "Enamorado", thinking: "Pensando",
};
export const SKIN_LABELS: Record<PetSkin, string> = { alien: "Alien", human: "Humano", face: "Carita" };
// Cómo se llama cada personaje (también lo usa la personalidad en lib/pet-ai.ts).
export const PET_NAMES: Record<PetSkin, string> = { alien: "Zort", human: "Pixel", face: "Bip" };

// Un mensaje de la charla con la mascota: lo que escribís vos, lo que contesta ella
// o lo que le dijo la mascota de otra placa (friend).
export type ChatEntry =
  | { from: "you"; text: string; at: string }
  | { from: "pet"; text: string; face: PetFace; skin: PetSkin; at: string }
  | { from: "friend"; text: string; face: PetFace; skin: PetSkin; board: string; at: string };

export const PET_SAY_MAX = 40;

export const isFace = (value: unknown): value is PetFace => PET_FACES.includes(value as PetFace);
export const isSkin = (value: unknown): value is PetSkin => PET_SKINS.includes(value as PetSkin);

// La placa no tiene tildes ni eñes: las cambia sola. Lo demás que no sea ASCII se quita.
export function cleanText(raw: string) {
  return raw.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[¿¡]/g, "")
    .replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();
}

export function cleanSay(raw: string) {
  const text = cleanText(raw);
  if (text.length <= PET_SAY_MAX) return text;
  // Si es más larga, se corta en la última palabra que entra, no en el medio de una.
  const cut = text.slice(0, PET_SAY_MAX + 1).lastIndexOf(" ");
  return (cut > 0 ? text.slice(0, cut) : text.slice(0, PET_SAY_MAX)).trim();
}

// Hasta dos renglones de 20 letras, como wrap_say() en la placa.
export function wrapSay(say: string) {
  return wrapAll(say).slice(0, 2);
}

// Una frase larga, partida en pantallas que entran enteras (dos renglones de 20 letras cada una).
export function screens(text: string) {
  const out: string[] = [];
  let cur = "";
  for (const word of cleanText(text).split(" ").filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (!cur || wrapAll(next).length <= 2) cur = next;
    else { out.push(cur); cur = word; }
  }
  if (cur) out.push(cur);
  return out.map((s) => cleanSay(s));
}

function wrapAll(say: string) {
  const lines: string[] = [];
  let cur = "";
  for (let word of say.split(" ").filter(Boolean)) {
    while (word.length > 20) {
      if (cur) { lines.push(cur); cur = ""; }
      lines.push(word.slice(0, 20)); word = word.slice(20);
    }
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= 20) cur += ` ${word}`;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  return lines;
}

type Sprite = {
  rows: string[]; pal: Record<string, string>;
  eyes: [number, number, number, number][]; mouth: [number, number]; cheeks: [number, number][];
  shoulder: number; arm: string; hand: string; ink: string; lips: string;
};

export const SPRITES: Record<Exclude<PetSkin, "face">, Sprite> = {
  human: {
    rows: [
      "....HHHH....", "..HHHHHHHH..", ".HHHHHHHHHH.", ".HHSSSSSSHH.",
      ".HSSSSSSSSH.", ".HSSSSSSSSH.", ".HSSSSSSSSH.", "..SSSSSSSS..",
      "...SSSSSS...", ".....SS.....", "...TTTTTT...", "...TTTTTT...",
      "...TTTTTT...", "...TTTTTT...", "...LLLLLL...", "...LL..LL...",
      "...LL..LL...", "..BBB..BBB..",
    ],
    pal: { H: "#784628", S: "#f0be96", T: "#e65a3c", L: "#3c5aaa", B: "#9696a0", A: "#b43c28" },
    eyes: [[4, 5, 1, 2], [7, 5, 1, 2]], mouth: [5, 7], cheeks: [[3, 7], [8, 7]],
    shoulder: 10, arm: "A", hand: "S", ink: "#28191e", lips: "#aa323c",
  },
  alien: {
    rows: [
      "..Y......Y..", "...G....G...", "...GGGGGG...", "..GGGGGGGG..",
      ".GGGGGGGGGG.", ".GGGGGGGGGG.", ".GGGGGGGGGG.", ".GGGGGGGGGG.",
      "..GGGGGGGG..", "...GGGGGG...", ".....GG.....", "...VVVVVV...",
      "...VVVVVV...", "...VVVVVV...", "...VVVVVV...", "...GG..GG...",
      "...GG..GG...", "..DDD..DDD..",
    ],
    pal: { G: "#6edc5a", Y: "#ffdc3c", V: "#825ad2", D: "#3c963c", W: "#5f3ca5" },
    eyes: [[2, 5, 3, 2], [7, 5, 3, 2]], mouth: [5, 8], cheeks: [[2, 7], [9, 7]],
    shoulder: 11, arm: "W", hand: "G", ink: "#0a140a", lips: "#1e461e",
  },
};

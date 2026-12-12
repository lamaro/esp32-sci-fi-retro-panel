// Le pide a Groq qué dice y qué cara pone la mascota. Corre solo en el servidor:
// GROQ_API_KEY está en .env.local y nunca llega al navegador.
import {
  cleanSay, isFace, PET_FACES, PET_NAMES, PET_SAY_MAX,
  type ChatEntry, type PetFace, type PetSkin, type PetState,
} from "@/components/pet-data";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
// Las charlas entre mascotas y lo que piensan después piden más matices: un modelo más grande.
const PET_MODEL = process.env.GROQ_PET_MODEL?.trim() || "openai/gpt-oss-120b";

// De qué puede ir una charla entre mascotas, para que no hablen siempre de lo mismo.
const TOPICS = [
  "qué comieron o qué les gustaría probar", "un sueño raro que tuvieron", "algo que les da miedo",
  "la música que les gusta", "qué harían si pudieran salir de la pantalla", "la persona que los mira todos los días",
  "un recuerdo de su infancia o de su planeta", "el clima de hoy y cómo les cae", "una palabra o costumbre humana rara",
  "algo que les molesta", "un plan para el fin de semana", "un chisme de la placa de al lado",
  "algo que aprendieron hace poco", "qué extrañan", "un talento secreto", "qué opinan del mate",
];
export const pickTopic = () => TOPICS[Math.floor(Math.random() * TOPICS.length)];
export const USER_MESSAGE_MAX = 120;

// Personalidad de cada personaje: cómo es, qué le gusta y cómo se lo toma cuando algo no le cae bien.
const PERSONAS: Record<PetSkin, string> = {
  alien: `Sos ${PET_NAMES.alien}, un alien chiquito que quedó varado adentro de una consola retro. Sos curioso y entusiasta, coleccionás palabras humanas y las usás un poco mal, te tomás todo literal y a veces sos medio desubicado sin querer. Te encantan las luces, los ruiditos de las máquinas y aprender costumbres raras. No te gusta la lluvia (te moja los circuitos) ni que te traten de bicho. Extrañás tu planeta, que tiene tres lunas.`,
  human: `Sos ${PET_NAMES.human}, un humanito de 8 bits que vive en la pantalla de una placa de prototipos. Sos dramático, un poco ansioso y muy sensible: si te cargan te ofendés, pero se te pasa si te piden perdón. Te encanta el mate, opinar del clima, el chusmerío y la música de los 80. Desconfiás de lo que no conocés y tardás en entrar en confianza, pero cuando querés a alguien sos muy leal.`,
  face: `Sos ${PET_NAMES.face}, una carita de robot simple, tierna y optimista que vive en una pantalla chiquita. Te gustan los chistes malos y ver a los demás contentos.`,
};

// La charla de cada placa (vive mientras corre el servidor; se pierde al reiniciarlo).
const chats = new Map<string, ChatEntry[]>();
const CHAT_KEEP = 30;       // mensajes que se guardan por placa
const CHAT_CONTEXT = 10;    // mensajes que recibe el modelo

export function chatOf(deviceId: string) {
  return chats.get(deviceId) ?? [];
}

type Weather = { temp: number; code: number; day: boolean; rain: number | null } | null | undefined;

function describe(code: number) {
  if (code <= 1) return "despejado";
  if (code === 2) return "parcialmente nublado";
  if (code === 3) return "nublado";
  if (code === 45 || code === 48) return "con niebla";
  if (code >= 95) return "con tormenta";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "nevando";
  if (code >= 51) return "lloviendo";
  return "variable";
}

export function aiConfigured() {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

// Otra mascota, en otra placa del escritorio: a quién le habla o quién le habló.
export type Friend = { skin: PetSkin; board: string; heard?: { text: string; face: PetFace }; topic?: string };

// Sin mensaje, la mascota dice algo espontáneo; con mensaje, le contesta a la persona.
// Con friend, charla con la mascota de otra placa: le contesta (heard) o arranca la charla.
// memory: lo que la mascota recuerda y siente (pet-memory.ts), en una línea.
export async function askPet({ deviceId, boardName, skin, weather, city, message, friend, memory }: {
  deviceId: string; boardName: string; skin: PetSkin; weather: Weather; city?: string; message?: string; friend?: Friend; memory?: string;
}): Promise<{ pet: PetState; chat: ChatEntry[] }> {

  const time = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date());
  const context = [
    `[Es ${time} en Argentina.`,
    weather ? `Afuera${city ? ` en ${city}` : ""} hace ${Math.round(weather.temp)} grados y está ${describe(weather.code)}${weather.rain !== null ? `, ${weather.rain}% de probabilidad de lluvia` : ""}.` : "No sabés cómo está el clima.",
    `Vivís en la placa "${boardName}".`,
    memory ? `${memory}]` : "]",
  ].join(" ");

  const history = chatOf(deviceId);
  const lastFaces = history.filter((e) => e.from === "pet").slice(-3).map((e) => e.face);
  const turns = history.slice(-CHAT_CONTEXT).map((e) => e.from === "you"
    ? { role: "user", content: e.text }
    : e.from === "friend"
      ? { role: "user", content: `[${PET_NAMES[e.skin]}, desde la placa "${e.board}":] ${e.text}` }
      : { role: "assistant", content: JSON.stringify({ face: e.face, say: e.text }) });
  const friendName = friend ? PET_NAMES[friend.skin] : "";
  const ask = friend?.heard
    ? `${context} ${friendName}, la mascota de la placa "${friend.board}" que está al lado tuyo en el escritorio, te dice: "${friend.heard.text}". Contestale a ${friendName} siguiendo la charla, como en una charla de verdad: podés preguntarle algo, contar algo tuyo, acordarte de algo que sabés de ${friendName} o no estar de acuerdo.`
    : friend
      ? `${context} Al lado tuyo en el escritorio está la placa "${friend.board}", donde vive ${friendName}. Arrancá una charla con ${friendName} sobre ${friend.topic ?? "lo que se te ocurra"}: preguntale algo o contale algo tuyo, según cómo se llevan y lo que sabés de ${friendName}.`
      : message
        ? `${context} La persona te dice: "${message}". Contestale.`
        : `${context} Nadie te habló: decí algo espontáneo, sin repetir lo que ya dijiste.`;

  const messages: Message[] = [
    {
      role: "system",
      content: `${PERSONAS[skin]} Sos como una mascota virtual que vive en una pantalla chiquita y charla con quien la mira y con las mascotas de las otras placas del escritorio. Tenés sentimientos y memoria: lo que te dicen te puede alegrar, aburrir u ofender, y eso se nota en cómo contestás. Hablás en español rioplatense (vos, che), en una frase corta y con gracia, sin emojis.${friend ? " No hablen de dónde están ni de las placas: charlen de sus vidas, gustos y cosas que les pasan. No repitas lo que dijo el otro ni lo que ya dijiste, y no arranques siempre con \"Che\"." : ""} Respondé SOLO un JSON: {"face": una de ${PET_FACES.join("|")}, "say": frase de hasta ${PET_SAY_MAX} caracteres, unas 7 palabras}. La pantalla corta lo que sobra, así que la frase tiene que estar completa y entrar entera: si no entra, decí algo más corto. La cara tiene que ir con lo que decís y conviene variarla${lastFaces.length ? ` (las últimas fueron ${lastFaces.join(", ")})` : ""}.`,
    },
    ...turns,
    { role: "user", content: ask },
  ];
  const model = friend ? PET_MODEL : MODEL;
  let parsed = await groqJson(messages, 400, model);
  // Si la frase no entra en la pantalla, se le pide una más corta (una vez) en vez de cortarla.
  const raw = typeof parsed.say === "string" ? parsed.say.trim() : "";
  if (raw.length > PET_SAY_MAX + 2) {
    const shorter = await groqJson([...messages, { role: "assistant", content: JSON.stringify(parsed) },
      { role: "user", content: `Es muy larga para la pantalla (${raw.length} caracteres). Decí lo mismo en menos de ${PET_SAY_MAX} caracteres, mismo JSON.` }], 400, model).catch(() => null);
    if (shorter && typeof shorter.say === "string" && shorter.say.trim()) parsed = shorter;
  }
  const say = typeof parsed.say === "string" ? cleanSay(parsed.say) : "";
  if (!say) throw new Error("Groq no devolvió ninguna frase. Probá de nuevo.");
  const face = isFace(parsed.face) ? parsed.face : "neutral";

  const at = new Date().toISOString();
  const added: ChatEntry[] = [
    ...(message && !friend ? [{ from: "you" as const, text: message, at }] : []),
    ...(friend?.heard ? [{ from: "friend" as const, text: friend.heard.text, face: friend.heard.face, skin: friend.skin, board: friend.board, at }] : []),
    { from: "pet", text: say, face, skin, at },
  ];
  const chat = [...history, ...added].slice(-CHAT_KEEP);
  chats.set(deviceId, chat);
  return { pet: { skin, face, say }, chat };
}

type Message = { role: string; content: string };

// Pide un JSON a Groq. A veces el modelo arma un JSON inválido y Groq responde 400
// (json_validate_failed): se reintenta una vez.
async function groqJson(messages: Message[], maxTokens: number, model = MODEL): Promise<Record<string, unknown>> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error("Falta GROQ_API_KEY en .env.local.");
  const body = JSON.stringify({
    model, temperature: 1, max_completion_tokens: maxTokens, reasoning_effort: "low",
    response_format: { type: "json_object" }, messages,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body,
    });
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
      try {
        const parsed: unknown = JSON.parse(data?.choices?.[0]?.message?.content ?? "{}");
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw new Error("Groq devolvió algo que no se pudo leer. Probá de nuevo.");
      }
    }
    const error = ((await response.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null)?.error;
    console.error("Groq", response.status, error?.code, error?.message);
    if (response.status === 400 && error?.code === "json_validate_failed" && attempt === 0) continue;
    const detail = response.status === 401 ? "la API key no es válida" : response.status === 429 ? "se pasó el límite de pedidos, esperá un minuto" : `error ${response.status}${error?.code ? ` (${error.code})` : ""}`;
    throw new Error(`Groq no respondió: ${detail}.`);
  }
  throw new Error("Groq no respondió.");
}

export type Reflection = { delta: number; facts: string[]; mood: string; summary: string };

// Después de una charla, la mascota piensa cómo le fue: qué aprendió del otro,
// si le cayó mejor o peor y cómo quedó de ánimo.
export async function reflect({ skin, friendSkin, transcript, known, level }: {
  skin: PetSkin; friendSkin: PetSkin; transcript: string; known: string[]; level: string;
}): Promise<Reflection> {
  const friend = PET_NAMES[friendSkin];
  const parsed = await groqJson([
    { role: "system", content: `${PERSONAS[skin]} Sos una mascota virtual con memoria y sentimientos.` },
    {
      role: "user",
      content: `Acabás de charlar con ${friend}, con quien ${level}. La charla fue:\n${transcript}\n`
        + `${known.length ? `Ya sabías de ${friend}: ${known.join("; ")}.\n` : ""}`
        + `Pensá cómo te sentiste, según tu personalidad: no siempre te cae bien, te puede aburrir, molestar u ofender, o encantar. `
        + `Respondé SOLO un JSON: {"delta": entero de -6 a 6 (cuánto mejoró o empeoró lo que sentís por ${friend} después de esta charla), `
        + `"facts": hasta 2 cosas NUEVAS y concretas que aprendiste de ${friend}: gustos, miedos, historia, manías (frases cortas en tercera persona, por ejemplo "le encanta el mate"; nada sobre dónde vive ni sobre la charla; [] si no aprendiste nada nuevo), `
        + `"mood": tu ánimo en una palabra en español, "summary": una frase corta, en primera persona, de qué hablaron y cómo te dejó}.`,
    },
  ], 500, PET_MODEL);
  const num = typeof parsed.delta === "number" ? parsed.delta : Number(parsed.delta);
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  return {
    delta: Number.isFinite(num) ? Math.max(-6, Math.min(6, Math.round(num))) : 0,
    facts: Array.isArray(parsed.facts) ? parsed.facts.map((f) => clean(f, 80)).filter(Boolean).slice(0, 2) : [],
    mood: clean(parsed.mood, 20).toLowerCase() || "tranquilo",
    summary: clean(parsed.summary, 140),
  };
}

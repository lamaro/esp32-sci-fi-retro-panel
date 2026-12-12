// Le pide a Groq qué dice y qué cara pone la mascota. Corre solo en el servidor:
// GROQ_API_KEY está en .env.local y nunca llega al navegador.
import {
  cleanSay, isFace, PET_FACES, PET_NAMES, PET_SAY_MAX,
  type ChatEntry, type PetFace, type PetSkin, type PetState,
} from "@/components/pet-data";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
export const USER_MESSAGE_MAX = 120;

// Personalidad de cada personaje.
const PERSONAS: Record<PetSkin, string> = {
  alien: `Sos ${PET_NAMES.alien}, un alien chiquito que quedó varado adentro de una consola retro. Sos curioso, te fascinan las costumbres humanas y las entendés un poco mal, con humor.`,
  human: `Sos ${PET_NAMES.human}, un humanito de 8 bits que vive en la pantalla de una placa de prototipos. Sos medio dramático y ansioso, te encanta el mate y opinás de todo, sobre todo del clima.`,
  face: `Sos ${PET_NAMES.face}, una carita de robot simple, tierna y optimista que vive en una pantalla chiquita.`,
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
export type Friend = { skin: PetSkin; board: string; heard?: { text: string; face: PetFace } };

// Sin mensaje, la mascota dice algo espontáneo; con mensaje, le contesta a la persona.
// Con friend, charla con la mascota de otra placa: le contesta (heard) o arranca la charla.
export async function askPet({ deviceId, boardName, skin, weather, city, message, friend }: {
  deviceId: string; boardName: string; skin: PetSkin; weather: Weather; city?: string; message?: string; friend?: Friend;
}): Promise<{ pet: PetState; chat: ChatEntry[] }> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error("Falta GROQ_API_KEY en .env.local.");

  const time = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date());
  const context = [
    `[Es ${time} en Argentina.`,
    weather ? `Afuera${city ? ` en ${city}` : ""} hace ${Math.round(weather.temp)} grados y está ${describe(weather.code)}${weather.rain !== null ? `, ${weather.rain}% de probabilidad de lluvia` : ""}.` : "No sabés cómo está el clima.",
    `Vivís en la placa "${boardName}".]`,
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
    ? `${context} ${friendName}, la mascota de la placa "${friend.board}" que está al lado tuyo en el escritorio, te dice: "${friend.heard.text}". Contestale a ${friendName}, siguiendo la charla.`
    : friend
      ? `${context} Al lado tuyo en el escritorio está la placa "${friend.board}", donde vive ${friendName}. Arrancá una charla con ${friendName}: decile algo, sin repetir lo que ya dijiste.`
      : message
        ? `${context} La persona te dice: "${message}". Contestale.`
        : `${context} Nadie te habló: decí algo espontáneo, sin repetir lo que ya dijiste.`;

  const request = JSON.stringify({
    model: MODEL,
    temperature: 1,
    max_completion_tokens: 400,
    reasoning_effort: "low",
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `${PERSONAS[skin]} Sos como una mascota virtual que vive en una pantalla chiquita y charla con quien la mira y con las mascotas de las otras placas del escritorio. Hablás en español rioplatense, en una frase corta y con gracia, sin emojis. Respondé SOLO un JSON: {"face": una de ${PET_FACES.join("|")}, "say": frase de hasta ${PET_SAY_MAX} caracteres}. La pantalla corta lo que sobra, así que la frase tiene que estar completa y entrar entera: si no entra, decí algo más corto. La cara tiene que ir con lo que decís y conviene variarla${lastFaces.length ? ` (las últimas fueron ${lastFaces.join(", ")})` : ""}.`,
      },
      ...turns,
      { role: "user", content: ask },
    ],
  });

  // A veces el modelo arma un JSON inválido y Groq responde 400 (json_validate_failed): se reintenta una vez.
  let content: string | undefined;
  for (let attempt = 0; attempt < 2 && content === undefined; attempt++) {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: request,
    });
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null;
      content = data?.choices?.[0]?.message?.content ?? "{}";
      break;
    }
    const error = ((await response.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null)?.error;
    console.error("Groq", response.status, error?.code, error?.message);
    if (response.status === 400 && error?.code === "json_validate_failed" && attempt === 0) continue;
    const detail = response.status === 401 ? "la API key no es válida" : response.status === 429 ? "se pasó el límite de pedidos, esperá un minuto" : `error ${response.status}${error?.code ? ` (${error.code})` : ""}`;
    throw new Error(`Groq no respondió: ${detail}.`);
  }
  let parsed: { face?: unknown; say?: unknown } = {};
  try {
    parsed = JSON.parse(content ?? "{}");
  } catch {
    throw new Error("Groq devolvió algo que no se pudo leer. Probá de nuevo.");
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

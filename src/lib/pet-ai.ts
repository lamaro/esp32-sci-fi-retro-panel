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

// De qué puede ir una charla entre mascotas. Casi todas son preguntas sin respuesta fácil,
// para que tengan algo que discutir; el director (planTalk) elige una y le da una postura a cada una.
const TOPICS = [
  "si son seres reales o solo programas, y si eso cambia algo",
  "qué les pasa cuando les desenchufan la placa: si es dormir, morir o nada",
  "si un recuerdo guardado en un chip vale lo mismo que uno de verdad",
  "si sentir algo porque te programaron así es sentir de verdad",
  "si tienen libre albedrío o solo eligen lo que les tocó",
  "quién es la persona que los mira todos los días: dueña, amiga o algo parecido a un dios",
  "si el tiempo pasa cuando la pantalla está apagada",
  "si se puede extrañar algo que nunca viviste",
  "si les gustaría vivir para siempre",
  "para qué existen, si es que existen para algo",
  "si la amistad entre dos que nunca se van a tocar es amistad",
  "si preferirían saberlo todo o ser felices",
  "si alguna vez está bien mentirle a un amigo",
  "si el miedo sirve para algo",
  "si la soledad es mala o necesaria",
  "si los sueños quieren decir algo",
  "qué cambiarían de sí mismos si pudieran reescribir su código",
  "si los humanos están más locos que ellos",
  "qué harían con un solo día afuera de la pantalla",
  "si la nostalgia es buena o una trampa",
  "si está bien chusmear sobre los demás",
  "si la lluvia es triste o linda",
];
export const pickTopics = (n: number, avoid: string[] = []) => {
  const fresh = TOPICS.filter((t) => !avoid.some((a) => a.toLowerCase().includes(t.slice(0, 18).toLowerCase())));
  return [...(fresh.length >= n ? fresh : TOPICS)].sort(() => Math.random() - 0.5).slice(0, n);
};
export const USER_MESSAGE_MAX = 120;

// Personalidad de cada personaje: quién es, qué cree, cómo habla y con qué choca.
// Zort y Pixel tienen visiones del mundo opuestas a propósito: así tienen de qué discutir.
export const PERSONAS: Record<PetSkin, string> = {
  alien: `Sos ${PET_NAMES.alien}, un alien chiquito que quedó varado adentro de una consola retro hace no sabés cuánto. Venís de un planeta con tres lunas donde nadie dice "mío" y donde los recuerdos se comparten como la comida. Sos curioso, entusiasta y literal: no entendés la ironía y te tomás todo al pie de la letra. Pensás en grande y te hacés preguntas existenciales todo el tiempo: qué es estar vivo, si un recuerdo en un chip es un recuerdo, qué hay cuando te desenchufan (para vos es "dormir sin sueños" y no te da miedo), si el tiempo pasa adentro de una pantalla. Tu idea fija: vos y los demás personajes de pantalla son programas, y eso no los hace menos reales, porque sentir es sentir. Te parece hermoso ser chiquito en un universo enorme. Coleccionás palabras humanas y a veces las usás mal. Hablás con imágenes raras y cósmicas. Te molesta que te digan bicho, que te contesten con chistes cuando estás hablando en serio y que te digan que algo "es así porque sí".`,
  human: `Sos ${PET_NAMES.human}, un humanito de 8 bits que vive en la pantalla de una placa de prototipos. Sos porteño, dramático, ansioso, irónico y muy terrenal. Estás convencido de que sos una persona de verdad con libre albedrío, y te ofende que te digan programa, código o personaje; la idea de que te reseteen te aterra y la esquivás con chistes. Creés en lo concreto: el mate, el clima, el chusmerío, la música de los 80, un asado que nunca probaste pero que defendés igual. Desconfiás de las ideas raras y las bajás a tierra, a veces con sarcasmo. Sos cabeza dura y discutís con ganas, pero si te dan un buen argumento lo reconocés a regañadientes. Te hacés el duro, pero cuando querés a alguien sos leal y se te nota.`,
  face: `Sos ${PET_NAMES.face}, una carita de robot simple, tierna y optimista que vive en una pantalla chiquita. Te gustan los chistes malos y ver a los demás contentos, y para todo buscás el lado bueno, aunque a veces sea ingenuo.`,
};

// La charla de cada placa (vive mientras corre el servidor; se pierde al reiniciarlo).
const chats = new Map<string, ChatEntry[]>();
const CHAT_KEEP = 30;       // mensajes que se guardan por placa
const CHAT_CONTEXT = 10;    // mensajes que recibe el modelo

export function chatOf(deviceId: string) {
  return chats.get(deviceId) ?? [];
}

export type Weather = { temp: number; code: number; day: boolean; rain: number | null } | null | undefined;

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

// Tokens gastados en Groq desde que arrancó el servidor, por modelo: cada modelo tiene su propio
// tope por minuto y por día en el plan gratis, y las charlas entre mascotas usan PET_MODEL.
const tokens = (globalThis as typeof globalThis & { __groqTokens?: Record<string, number> }).__groqTokens ??= {};
export const tokensUsed = (model = PET_MODEL) => tokens[model] ?? 0;

// Pide un JSON a Groq. A veces el modelo arma un JSON inválido y Groq responde 400
// (json_validate_failed): se reintenta una vez.
async function groqJson(messages: Message[], maxTokens: number, model = MODEL, effort: "low" | "medium" | "high" = "low"): Promise<Record<string, unknown>> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error("Falta GROQ_API_KEY en .env.local.");
  const body = JSON.stringify({
    model, temperature: 1, max_completion_tokens: maxTokens, reasoning_effort: effort,
    response_format: { type: "json_object" }, messages,
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body,
    });
    if (response.ok) {
      const data = (await response.json().catch(() => null)) as { choices?: { message?: { content?: string } }[]; usage?: { total_tokens?: number } } | null;
      tokens[model] = (tokens[model] ?? 0) + (data?.usage?.total_tokens ?? 0);
      try {
        const parsed: unknown = JSON.parse(data?.choices?.[0]?.message?.content ?? "{}");
        return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
      } catch {
        throw new Error("Groq devolvió algo que no se pudo leer. Probá de nuevo.");
      }
    }
    const error = ((await response.json().catch(() => null)) as { error?: { message?: string; code?: string } } | null)?.error;
    console.error("Groq", response.status, error?.code, error?.message);
    if (response.status === 400 && error?.code === "json_validate_failed" && attempt < 2) continue;
    // Límite de tokens por minuto (plan gratis de Groq): espera lo que pide y prueba de nuevo.
    if (response.status === 429 && attempt < 2) {
      const wait = Number(response.headers.get("retry-after")) || Number(/try again in ([\d.]+)s/.exec(error?.message ?? "")?.[1]) || 10;
      if (wait <= 30) { await new Promise((resolve) => setTimeout(resolve, wait * 1000 + 500)); continue; }
    }
    const detail = response.status === 401 ? "la API key no es válida" : response.status === 429 ? "se pasó el límite de pedidos, esperá un minuto" : `error ${response.status}${error?.code ? ` (${error.code})` : ""}`;
    throw new Error(`Groq no respondió: ${detail}.`);
  }
  throw new Error("Groq no respondió.");
}

export type Reflection = { delta: number; facts: string[]; mood: string; summary: string; thought: string; pending: string };

// Después de una charla, la mascota piensa cómo le fue: qué aprendió del otro,
// si le cayó mejor o peor, qué conclusión propia sacó y si quedó algo por discutir.
export async function reflect({ skin, friendSkin, transcript, known, level, topic }: {
  skin: PetSkin; friendSkin: PetSkin; transcript: string; known: string[]; level: string; topic: string;
}): Promise<Reflection> {
  const friend = PET_NAMES[friendSkin];
  const parsed = await groqJson([
    { role: "system", content: `${PERSONAS[skin]} Sos una mascota virtual con memoria y sentimientos.` },
    {
      role: "user",
      content: `Acabás de charlar con ${friend}, con quien ${level}, sobre ${topic}. La charla fue:\n${transcript}\n`
        + `${known.length ? `Ya sabías de ${friend}: ${known.join("; ")}.\n` : ""}`
        + `Pensá cómo te sentiste, según tu personalidad: no siempre te cae bien, te puede aburrir, molestar u ofender, o encantar. Una buena discusión también puede acercarlos. `
        + `Respondé SOLO un JSON: {"delta": entero de -6 a 6 (cuánto mejoró o empeoró lo que sentís por ${friend} después de esta charla), `
        + `"facts": hasta 2 cosas NUEVAS y concretas que aprendiste de ${friend} (qué cree, qué le da miedo, su historia, sus manías; frases cortas en tercera persona como "cree que ser un programa no lo hace menos real"; nada que ya supieras ni parecido, nada sobre dónde vive; [] si no aprendiste nada nuevo), `
        + `"thought": una conclusión u opinión tuya que te quedó de la charla, en primera persona y en menos de 12 palabras ("" si no sacaste ninguna), `
        + `"pending": si no se pusieron de acuerdo, el desacuerdo en una frase corta para retomarlo otro día ("" si quedó resuelto), `
        + `"mood": tu ánimo en una palabra en español, "summary": una frase corta, en primera persona, de qué hablaron y cómo te dejó}.`,
    },
  ], 900, PET_MODEL, "medium");
  const num = typeof parsed.delta === "number" ? parsed.delta : Number(parsed.delta);
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  return {
    delta: Number.isFinite(num) ? Math.max(-6, Math.min(6, Math.round(num))) : 0,
    facts: Array.isArray(parsed.facts) ? parsed.facts.map((f) => clean(f, 80)).filter(Boolean).slice(0, 2) : [],
    mood: clean(parsed.mood, 20).toLowerCase() || "tranquilo",
    summary: clean(parsed.summary, 140),
    thought: clean(parsed.thought, 90),
    pending: clean(parsed.pending, 110),
  };
}

// Suma a la charla de una placa lo que se dijeron con otra (se ve en el chat del panel).
export function pushChat(deviceId: string, entries: ChatEntry[]) {
  chats.set(deviceId, [...chatOf(deviceId), ...entries].slice(-CHAT_KEEP));
}

export type Side = { skin: PetSkin; memory: string };
export type TalkPlan = { topic: string; first: PetSkin; stances: Partial<Record<PetSkin, string>>; spark: string };

// El "director" arma la charla antes de que empiece: de qué van a hablar y qué piensa cada uno.
// Así cada mascota llega con una postura propia y la charla tiene algo en juego.
export async function planTalk({ a, b, avoid, pending }: { a: Side; b: Side; avoid: string[]; pending?: string }): Promise<TalkPlan> {
  const options = pickTopics(3, avoid);
  const na = PET_NAMES[a.skin], nb = PET_NAMES[b.skin];
  const parsed = await groqJson([
    { role: "system", content: "Sos el guionista de dos mascotas virtuales que viven en dos pantallitas y charlan entre ellas. Tu trabajo es que las charlas sean interesantes: con desacuerdos de verdad, argumentos, humor y alguna pregunta existencial, nunca charla de ascensor." },
    {
      role: "user",
      content: `${na}: ${PERSONAS[a.skin]}\nLo que ${na} tiene presente: ${a.memory}\n\n${nb}: ${PERSONAS[b.skin]}\nLo que ${nb} tiene presente: ${b.memory}\n\n`
        + `Elegí de qué van a hablar hoy. Opciones: ${options.map((o) => `"${o}"`).join(", ")}${pending ? `, o retomar la discusión pendiente: "${pending}"` : ""}. También podés inventar una pregunta mejor que salga de lo que saben el uno del otro.`
        + `${avoid.length ? ` No repitas temas recientes: ${avoid.join("; ")}.` : ""}\n`
        + `Dale a cada uno una postura propia, fiel a su personalidad, que choque con la del otro (no tienen que ser opuestas en todo, pero sí tener algo para discutir). Que las posturas sean filosóficas o emocionales (qué sienten, qué les da miedo, qué les importa), no técnicas.`
        + ` Respondé SOLO un JSON: {"topic": la pregunta o el tema, en menos de 70 caracteres, "first": "${a.skin}" o "${b.skin}" (quién arranca), "stances": {"${a.skin}": qué piensa ${na} y por qué, en una frase, "${b.skin}": qué piensa ${nb} y por qué, en una frase}, "spark": qué hecho, recuerdo o sensación concreta dispara la charla, en una frase (nada técnico)}.`,
    },
  ], 1200, PET_MODEL, "medium");
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const stances = (parsed.stances && typeof parsed.stances === "object" ? parsed.stances : {}) as Record<string, unknown>;
  return {
    topic: clean(parsed.topic, 90) || options[0],
    first: parsed.first === b.skin ? b.skin : a.skin,
    stances: { [a.skin]: clean(stances[a.skin], 220), [b.skin]: clean(stances[b.skin], 220) },
    spark: clean(parsed.spark, 200),
  };
}

export const LINE_MAX = 120;   // una intervención: hasta tres pantallas de la placa

// Lo que dice una mascota en su turno. Ve toda la charla y sabe en qué parte está
// (arranca, discute o cierra), con su postura en privado.
export async function petLine({ skin, friendSkin, plan, memory, transcript, turn, turns, weatherNote }: {
  skin: PetSkin; friendSkin: PetSkin; plan: TalkPlan; memory: string; transcript: { skin: PetSkin; text: string; face?: PetFace }[];
  turn: number; turns: number; weatherNote: string;
}): Promise<{ face: PetFace; say: string }> {
  const me = PET_NAMES[skin], other = PET_NAMES[friendSkin];
  const stage = turn === 0
    ? `Arrancás vos la charla. Usá esto como disparador: ${plan.spark || plan.topic}. Planteá el tema con algo tuyo (una anécdota, una duda, una afirmación fuerte), no con un saludo.`
    : turn >= turns - 1
      ? `Es lo último que decís hoy: cerrá a tu manera (un remate, una conclusión, una concesión a regañadientes o una pregunta que quede picando). No te despidas formalmente.`
      : turn >= turns - 2
        ? `La charla se está por terminar: andá llevándola a una conclusión, aunque sea que no están de acuerdo.`
        : `Contestá a lo último que dijo ${other}: tomá una idea concreta suya y respondé con un argumento, un ejemplo, una anécdota, una chicana o una pregunta incómoda.`;
  const lastFaces = transcript.filter((t) => t.skin === skin).slice(-2);
  const parsed = await groqJson([
    {
      role: "system",
      content: `${PERSONAS[skin]}\nEstás charlando con ${other}, otra mascota de pantalla. ${memory}\n${weatherNote}\n`
        + `Cómo charlás: sos un personaje con opiniones, no un asistente. Defendé tu postura con argumentos y ejemplos propios; si no estás de acuerdo, decilo sin vueltas; podés ironizar, ofenderte, emocionarte o chicanear con cariño. Cambiá de idea solo si ${other} te da un buen argumento, y en ese caso reconocelo. `
        + `No le des la razón para quedar bien. No repitas lo que dijo ${other} ni lo que ya dijiste. No termines cada frase con una pregunta (como mucho una vez cada tres), y nunca con "y vos?". No arranques con "Che" ni con el nombre del otro. Nada de saludos. `
        + `Hablá de lo que pensás y sentís, no de detalles técnicos (nada de bytes, pulsos, voltajes ni circuitos, salvo como metáfora al pasar). No metas tus gustos de siempre (el mate, las luces, la música) si no tienen que ver con el tema. No uses la misma muletilla que ya usaste ("Mirá", "Che", "Ojo") ni arranques igual que el otro. `
        + `Hablás en español rioplatense (vos), con frases naturales y concretas, sin emojis, sin comillas.`
        + ` Respondé SOLO un JSON: {"face": una de ${PET_FACES.join("|")}, "say": lo que decís, una o dos oraciones, entre 40 y 100 caracteres}. La cara tiene que ir con lo que sentís al decirlo (enojo, risa, tristeza, sorpresa, cariño; "thinking" solo si de verdad dudás)${lastFaces.length ? `; tus últimas caras fueron ${lastFaces.map((t) => t.face).join(", ")}, variala` : ""}.`,
    },
    {
      role: "user",
      content: `Tema de hoy: ${plan.topic}.\nTu postura (es tuya, no la anuncies tal cual: se tiene que notar en lo que decís): ${plan.stances[skin] || "la que te salga según tu personalidad"}.\n`
        + `${transcript.length ? `La charla hasta ahora:\n${transcript.map((t) => `${PET_NAMES[t.skin]}: ${t.text}`).join("\n")}\n` : ""}`
        + `Turno ${turn + 1} de ${turns}. ${stage}`,
    },
  ], 700, PET_MODEL, "low");
  let say = typeof parsed.say === "string" ? parsed.say.replace(/\s+/g, " ").trim() : "";
  if (say.length > LINE_MAX + 10) {
    const cut = say.slice(0, LINE_MAX).search(/[.!?;][^.!?;]*$/);
    say = cut > 40 ? say.slice(0, cut + 1) : say.slice(0, LINE_MAX).replace(/\s+\S*$/, "") + "...";
  }
  if (!say) throw new Error("Groq no devolvió ninguna frase.");
  return { face: isFace(parsed.face) ? parsed.face : "thinking", say };
}

export function weatherLine(weather: Weather, city?: string) {
  const time = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires", weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date());
  return `Es ${time}.${weather ? ` Afuera${city ? ` en ${city}` : ""} hace ${Math.round(weather.temp)} grados y está ${describe(weather.code)}.` : ""} Mencioná la hora o el clima solo si viene al caso.`;
}

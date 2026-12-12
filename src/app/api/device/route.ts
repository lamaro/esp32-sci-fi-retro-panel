import { displayLines } from "@/components/display-text";
import { cleanSay, isFace, isSkin, PET_NAMES, type PetSkin, type PetState } from "@/components/pet-data";
import { aiConfigured, askPet, chatOf, pickTopic, reflect, USER_MESSAGE_MAX } from "@/lib/pet-ai";
import { homeSkins, lastSeen, loadMemory, type PetMemory, memoryContext, relationLevel, remember, saveMemory, saveTalk, selfContext } from "@/lib/pet-memory";
import { NextRequest } from "next/server";

type DeviceReply = { online?: unknown; led?: unknown; uptime?: unknown; ip?: unknown; rssi?: unknown; display?: unknown; scene?: unknown; textSupported?: unknown; weatherCity?: unknown; weather?: unknown; pet?: unknown };
type GeoResult = { name?: unknown; latitude?: unknown; longitude?: unknown; admin1?: unknown; country?: unknown };

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Busca la ciudad con el geocodificador público de Open-Meteo (sin clave).
// Acepta "Ciudad" o "Ciudad, provincia o país" para desambiguar.
async function geocode(query: string) {
  const [name, ...rest] = query.split(",").map((part) => part.trim());
  const hint = plain(rest.join(" ")).toLowerCase();
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name, count: "10", language: "es", format: "json" }).toString();
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const data = (await response.json()) as { results?: GeoResult[] };
    const results = (data.results ?? []).filter((r) => typeof r.name === "string" && typeof r.latitude === "number" && typeof r.longitude === "number");
    const match = results.find((r) => !hint || plain(`${r.admin1 ?? ""} ${r.country ?? ""}`).toLowerCase().includes(hint));
    if (!match) return null;
    const label = [match.name, match.admin1, match.country].filter((part) => typeof part === "string" && part).join(", ");
    const screenName = plain(match.name as string).toUpperCase().replace(/[^A-Z0-9 .'-]/g, "").trim().slice(0, 20);
    if (!screenName) return null;
    return { label, city: { name: screenName, lat: match.latitude as number, lon: match.longitude as number } };
  } catch {
    return null;
  }
}

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, max-age=0" } });
}

function isPrivateIpv4(hostname: string) {
  const octets = hostname.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = octets;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

type Device = { id: string; name: string; baseUrl: string };

// Acepta una IP privada o un nombre .local, con o sin http://, sin rutas.
function localOrigin(raw: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    const localHost = isPrivateIpv4(url.hostname) || url.hostname.toLowerCase().endsWith(".local");
    if (url.protocol !== "http:" || !localHost || url.username || url.password || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function slug(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "placa";
}

// ESP32_DEVICES="Consola=192.168.1.50,Holo=192.168.1.51" (nombre=IP, separadas por comas).
// Si no está, usa ESP32_BASE_URL como una sola placa. Todas comparten ESP32_API_TOKEN.
function getDevices(): Device[] {
  const devices: Device[] = [];
  const list = process.env.ESP32_DEVICES?.trim();
  const entries = list
    ? list.split(",").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
        const at = entry.indexOf("=");
        return at > 0 ? [entry.slice(0, at).trim(), entry.slice(at + 1).trim()] : [entry, entry];
      })
    : process.env.ESP32_BASE_URL ? [["ESP32", process.env.ESP32_BASE_URL.trim()]] : [];
  for (const [name, address] of entries) {
    const baseUrl = localOrigin(address);
    if (!baseUrl || !name) continue;
    let id = slug(name);
    for (let n = 2; devices.some((device) => device.id === id); n++) id = `${slug(name)}-${n}`;
    devices.push({ id, name: name.slice(0, 40), baseUrl });
  }
  return devices;
}

function getConfig(deviceId?: string | null) {
  const token = process.env.ESP32_API_TOKEN;
  const devices = getDevices();
  if (!token || devices.length === 0) return null;
  const device = devices.find((d) => d.id === deviceId) ?? devices[0];
  return { token, device, devices: devices.map(({ id, name }) => ({ id, name })) };
}

type Config = NonNullable<ReturnType<typeof getConfig>>;

async function callDevice(config: Config, path: "/api/status" | "/api/led" | "/api/restart" | "/api/display" | "/api/pet", init?: RequestInit) {
  try {
    return await fetch(`${config.device.baseUrl}${path}`, {
      ...init,
      cache: "no-store",
      redirect: "error",
      // Cambiar de escena puede tardar más: la primera vez que se elige la mascota,
      // la placa carga su código antes de responder (unos 2 s).
      signal: AbortSignal.timeout(path === "/api/display" ? 6000 : 2500),
      headers: { Authorization: `Bearer ${config.token}`, Accept: "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  // Use request-time data so the response isn't frozen at build time.
  request.headers.get("host");
  const config = getConfig(request.nextUrl.searchParams.get("device"));
  if (!config) return json({ configured: false, connected: false, devices: [], message: "Falta configurar las placas (ESP32_DEVICES) y el token del ESP32." });
  const which = { devices: config.devices, device: config.device.id, aiSupported: aiConfigured() };

  const response = await callDevice(config, "/api/status");
  if (!response?.ok) return json({ ...which, configured: true, connected: false, message: `${config.device.name} no está disponible. Revisá que esté conectada al Wi-Fi local.` });

  const data = (await response.json().catch(() => null)) as DeviceReply | null;
  if (!data || typeof data !== "object") return json({ ...which, configured: true, connected: false, message: "La placa devolvió una respuesta que no pudimos leer." });

  return json({
    ...which,
    configured: true,
    textSupported: data.textSupported === true,
    connected: data.online !== false,
    ...(typeof data.led === "boolean" ? { led: data.led } : {}),
    ...(typeof data.uptime === "number" ? { uptime: data.uptime } : {}),
    ...(typeof data.ip === "string" ? { ip: data.ip } : {}),
    ...(typeof data.rssi === "number" ? { rssi: data.rssi } : {}),
    ...(typeof data.display === "string" ? { display: data.display } : {}),
    ...(typeof data.scene === "string" ? { scene: data.scene } : {}),
    ...(typeof data.weatherCity === "string" ? { weatherCity: data.weatherCity } : {}),
    ...(readWeather(data.weather) ? { weather: readWeather(data.weather) } : {}),
    ...(readPet(data.pet) ? { pet: readPet(data.pet) } : {}),
    aiSupported: aiConfigured(),
    chat: chatOf(config.device.id),
    message: data.online === false ? `${config.device.name} informa que está desconectada.` : `${config.device.name} disponible en la red local.`,
  });
}

// La mascota que tiene la placa (firmware con "pet" en /api/status).
function readPet(raw: unknown): PetState | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (!isSkin(p.skin) || !isFace(p.face)) return null;
  return { skin: p.skin, face: p.face, say: typeof p.say === "string" ? cleanSay(p.say) : "" };
}

// Último dato de clima que tiene la placa (firmware con "weather" en /api/status).
function readWeather(raw: unknown) {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const temp = num(w.temp);
  if (temp === null) return null;
  return {
    temp, feels: num(w.feels), hum: num(w.hum), code: num(w.code) ?? 0, day: w.day !== false,
    max: num(w.max), min: num(w.min), rain: num(w.rain),
    time: typeof w.time === "string" ? w.time.slice(0, 5) : "",
    // Pronóstico: [día de la semana, día del mes, código, máx, mín, lluvia] por día.
    days: Array.isArray(w.days)
      ? w.days.slice(0, 3).flatMap((d) => Array.isArray(d) && typeof d[0] === "string" && num(d[3]) !== null
        ? [{ weekday: String(d[0]).slice(0, 3), date: num(d[1]) ?? 0, code: num(d[2]) ?? 0, max: num(d[3])!, min: num(d[4]), rain: num(d[5]) }]
        : [])
      : [],
  };
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  // Compare against the Host header the browser sent: behind `next start` on the
  // Core Pi (HOSTNAME=0.0.0.0) request.url says 0.0.0.0, not core.local.
  const host = request.headers.get("host");
  let sameOrigin = false;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      const requestUrl = new URL(`${originUrl.protocol}//${host}`);
      const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
      const sameHost = originUrl.hostname === requestUrl.hostname
        || (loopbackHosts.has(originUrl.hostname) && loopbackHosts.has(requestUrl.hostname));
      sameOrigin = (originUrl.protocol === "http:" || originUrl.protocol === "https:")
        && originUrl.port === requestUrl.port
        && sameHost
        && originUrl.username === ""
        && originUrl.password === "";
    } catch {
      sameOrigin = false;
    }
  }
  if (!sameOrigin) return json({ configured: false, connected: false, message: "Solicitud de origen no permitido." }, 403);

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return json({ configured: false, connected: false, message: "La instrucción no es válida." }, 400);
  }
  const config = getConfig("device" in body && typeof body.device === "string" ? body.device : null);
  if (!config) return json({ configured: false, connected: false, message: "Primero configurá las placas y el token en .env.local." }, 503);
  if ("device" in body && body.device !== config.device.id) return json({ message: "Esa placa no está en la lista." }, 404);

  if ("action" in body && body.action === "restart") {
    const response = await callDevice(config, "/api/restart", { method: "POST" });
    if (!response?.ok) return json({ configured: true, connected: false, message: "No se pudo reiniciar el ESP32." }, 502);
    return json({ configured: true, connected: true, message: "Reinicio solicitado. La placa volverá a conectarse en unos segundos." });
  }

  // La mascota habla: Groq elige la frase y la cara, y se mandan a la placa.
  if ("action" in body && body.action === "talk") {
    if (!aiConfigured()) return json({ message: "Falta GROQ_API_KEY en .env.local." }, 503);
    const skin = "skin" in body && isSkin(body.skin) ? body.skin : null;
    const rawMessage = "message" in body ? body.message : undefined;
    if (rawMessage !== undefined && (typeof rawMessage !== "string" || rawMessage.trim().length > USER_MESSAGE_MAX)) {
      return json({ message: `Escribí hasta ${USER_MESSAGE_MAX} caracteres.` }, 400);
    }
    const message = typeof rawMessage === "string" && rawMessage.trim() ? rawMessage.trim().replace(/\s+/g, " ") : undefined;
    const statusResponse = await callDevice(config, "/api/status");
    const status = statusResponse?.ok ? ((await statusResponse.json().catch(() => null)) as DeviceReply | null) : null;
    if (!status) return json({ configured: true, connected: false, message: `${config.device.name} no responde.` }, 502);
    const weather = readWeather(status.weather);
    let pet: PetState;
    let chat;
    try {
      const petSkin = skin ?? homeSkins()[config.device.id] ?? readPet(status.pet)?.skin ?? "alien";
      const memory = loadMemory(config.device.id, petSkin, config.device.name);
      ({ pet, chat } = await askPet({
        deviceId: config.device.id, boardName: config.device.name, skin: petSkin,
        weather, city: typeof status.weatherCity === "string" ? status.weatherCity : undefined, message,
        memory: selfContext(memory),
      }));
    } catch (error) {
      return json({ configured: true, connected: true, message: error instanceof Error ? error.message : "Groq no respondió." }, 502);
    }
    const response = await callDevice(config, "/api/display", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "pet", skin: pet.skin, face: pet.face, text: pet.say }),
    });
    if (!response?.ok) return json({ configured: true, connected: false, pet, chat, message: "Contestó, pero la placa no recibió la frase." }, 502);
    return json({ configured: true, connected: true, display: "pet", pet, chat, message: "Dijo algo nuevo." });
  }

  // Dos mascotas charlan entre ellas, cada una en su placa: arranca una, contesta la otra, y así.
  if ("action" in body && body.action === "converse") {
    if (!aiConfigured()) return json({ message: "Falta GROQ_API_KEY en .env.local." }, 503);
    if (conversing) return json({ message: "Ya están charlando." }, 409);
    const onlyPet = "onlyPet" in body && body.onlyPet === true;
    const turns = Math.min(6, Math.max(2, "turns" in body && typeof body.turns === "number" ? Math.round(body.turns) : 3));
    conversing = true;
    try {
      return json(await converse(config.devices.map((d) => d.id), turns, onlyPet));
    } catch (error) {
      return json({ message: error instanceof Error ? error.message : "No pudieron charlar." }, 502);
    } finally {
      conversing = false;
    }
  }

  if ("display" in body) {
    const modes = ["status", "sunset", "colors", "animation", "text", "console", "hacker", "fatal", "weather", "forecast", "pet", "life", "random"] as const;
    if (typeof body.display !== "string" || !modes.includes(body.display as (typeof modes)[number])) {
      return json({ configured: false, connected: false, message: "Elegí un modo de pantalla válido." }, 400);
    }
    const text = "text" in body ? body.text : undefined;
    const lines = body.display === "text" && typeof text === "string"
      ? displayLines(text) : null;
    if (body.display === "text" && !lines) {
      return json({ message: "Escribí hasta 30 caracteres válidos." }, 400);
    }
    const cityQuery = (body.display === "weather" || body.display === "forecast") && "city" in body ? body.city : undefined;
    let place: Awaited<ReturnType<typeof geocode>> = null;
    if (cityQuery !== undefined) {
      if (typeof cityQuery !== "string" || !cityQuery.trim() || cityQuery.length > 60) {
        return json({ message: "Escribí el nombre de una ciudad." }, 400);
      }
      place = await geocode(cityQuery);
      if (!place) return json({ message: `No encontramos "${cityQuery.trim()}". Probá con "Ciudad, país".` }, 404);
    }
    // Mascota a mano: personaje, cara y frase elegidos en el panel.
    let pet: PetState | null = null;
    if (body.display === "pet") {
      const skin = "skin" in body ? body.skin : undefined;
      const face = "face" in body ? body.face : undefined;
      const say = "text" in body ? body.text : "";
      if (!isSkin(skin) || !isFace(face) || typeof say !== "string") return json({ message: "Elegí un personaje y una cara." }, 400);
      pet = { skin, face, say: cleanSay(say) };
    }
    const response = await callDevice(config, "/api/display", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: body.display, ...(lines ? { text: lines.join("\n") } : {}), ...(place ? { city: place.city } : {}),
        ...(pet ? { skin: pet.skin, face: pet.face, text: pet.say } : {}),
      }),
    });
    if (!response?.ok) return json({ configured: true, connected: false, message: "No se pudo enviar el modo a la pantalla." }, 502);
    return json({
      configured: true, connected: true, display: body.display,
      ...(place ? { weatherCity: place.city.name } : {}),
      ...(pet ? { pet } : {}),
      message: place ? `${body.display === "forecast" ? "Pronóstico" : "Clima"} de ${place.label}.` : "Modo enviado a la pantalla.",
    });
  }

  if (!("led" in body) || typeof body.led !== "boolean") {
    return json({ configured: false, connected: false, message: "La instrucción debe incluir led: true o led: false." }, 400);
  }

  const response = await callDevice(config, "/api/led", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ on: body.led }),
  });
  if (!response?.ok) return json({ configured: true, connected: false, message: "No se pudo enviar el comando al ESP32." }, 502);

  const data = (await response.json().catch(() => null)) as DeviceReply | null;
  return json({ configured: true, connected: true, led: typeof data?.led === "boolean" ? data.led : body.led, message: "Comando enviado." });
}

let conversing = false;
const READ_MS = 7000;   // cuánto se deja cada frase en pantalla antes de que conteste la otra
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// La memoria vive en la placa (pet.json) y el Núcleo guarda una copia.
// Si el Núcleo no la tiene (base nueva), la trae de la placa.
async function memoryOf(config: Config, skin: PetSkin): Promise<PetMemory> {
  const memory = loadMemory(config.device.id, skin, config.device.name);
  if (Object.keys(memory.friends).length > 0) return memory;
  const response = await callDevice(config, "/api/pet");
  const saved = response?.ok ? ((await response.json().catch(() => null)) as PetMemory | null) : null;
  if (saved && saved.v === 1 && saved.skin === skin && saved.friends && typeof saved.friends === "object") {
    const restored = { ...memory, ...saved, board: config.device.name };
    saveMemory(config.device.id, restored);
    return restored;
  }
  return memory;
}

// Copia la memoria a la placa; si no entra (4 KB), manda menos recuerdos.
async function sendMemory(config: Config, memory: PetMemory) {
  let body = JSON.stringify(memory);
  for (let keep = 6; body.length > 3800 && keep >= 0; keep -= 2) {
    const friends = Object.fromEntries(Object.entries(memory.friends).map(([id, f]) => [id, { ...f, facts: f.facts.slice(-keep) }]));
    body = JSON.stringify({ ...memory, friends });
  }
  const response = await callDevice(config, "/api/pet", { method: "POST", headers: { "Content-Type": "application/json" }, body });
  if (!response?.ok) console.error(`pet.json: ${config.device.name} no la guardó (${response?.status ?? "sin respuesta"})`);
}

type Talker = { config: Config; skin: PetSkin; weather: ReturnType<typeof readWeather>; city?: string };
type Line = { device: string; board: string; pet: PetState };

async function readTalker(id: string, onlyPet: boolean): Promise<Talker | null> {
  const config = getConfig(id);
  if (!config) return null;
  const response = await callDevice(config, "/api/status");
  const status = response?.ok ? ((await response.json().catch(() => null)) as DeviceReply | null) : null;
  if (!status || status.online === false || (onlyPet && status.display !== "pet" && status.display !== "life")) return null;
  return {
    config, skin: homeSkins()[id] ?? readPet(status.pet)?.skin ?? "alien", weather: readWeather(status.weather),
    city: typeof status.weatherCity === "string" ? status.weatherCity : undefined,
  };
}

async function show(talker: Talker, pet: PetState) {
  const response = await callDevice(talker.config, "/api/display", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "pet", skin: pet.skin, face: pet.face, text: pet.say }),
  });
  if (!response?.ok) throw new Error(`${talker.config.device.name} no recibió la frase.`);
}

const ago = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} minutos` : seconds < 86400 ? `${Math.round(seconds / 3600)} horas` : `${Math.round(seconds / 86400)} días`;

async function converse(ids: string[], turns: number, onlyPet: boolean) {
  const found = await Promise.all(ids.map((id) => readTalker(id, onlyPet)));
  const talkers = found.filter((t): t is Talker => t !== null).sort(() => Math.random() - 0.5).slice(0, 2);
  const homes = homeSkins();

  // Si la otra placa está apagada, su mascota duerme: a veces la que está sola la extraña.
  if (talkers.length === 1 && onlyPet && Math.random() < 0.35) {
    const me = talkers[0];
    const awayId = ids.find((id) => id !== me.config.device.id);
    const away = awayId ? getConfig(awayId)?.device : undefined;
    const awaySkin = awayId ? homes[awayId] : undefined;
    const seen = away ? lastSeen(away.id) : null;
    // Si respondió hace poco, está despierta pero en otra escena: no duerme.
    const asleep = seen === null || Date.now() / 1000 - seen > 300;
    if (away && awaySkin && asleep) {
      const memory = await memoryOf(me.config, me.skin);
      const name = PET_NAMES[awaySkin];
      const note = `${name} no está: su placa "${away.name}" está apagada${seen ? ` hace ${ago(Date.now() / 1000 - seen)}` : ""}, así que está durmiendo. ${memoryContext(memory, away.id, name)} Decí algo sobre eso, según cómo te llevás con ${name}.`;
      const { pet } = await askPet({
        deviceId: me.config.device.id, boardName: me.config.device.name, skin: me.skin, weather: me.weather, city: me.city, memory: note,
      });
      await show(me, pet);
      return { lines: [{ device: me.config.device.id, board: me.config.device.name, pet }], message: `${PET_NAMES[me.skin]} está sola: ${name} duerme.` };
    }
  }
  if (talkers.length < 2) {
    return { lines: [], message: onlyPet ? "Hacen falta dos placas conectadas mostrando la mascota." : "Hacen falta dos placas conectadas." };
  }

  // Dos personajes iguales se llamarían igual: la segunda placa usa otro.
  if (talkers[1].skin === talkers[0].skin) talkers[1].skin = talkers[0].skin === "human" ? "alien" : "human";
  const memories = await Promise.all(talkers.map((t) => memoryOf(t.config, t.skin)));

  const lines: Line[] = [];
  let heard: { text: string; face: PetState["face"] } | undefined;
  let shownAt = 0;
  const topic = pickTopic();
  for (let i = 0; i < turns; i++) {
    const meI = i % 2;
    const me = talkers[meI];
    const other = talkers[1 - meI];
    const { pet } = await askPet({
      deviceId: me.config.device.id, boardName: me.config.device.name, skin: me.skin, weather: me.weather, city: me.city,
      friend: { skin: other.skin, board: other.config.device.name, heard, topic },
      memory: memoryContext(memories[meI], other.config.device.id, PET_NAMES[other.skin]),
    });
    if (i > 0) await sleep(Math.max(0, shownAt + READ_MS - Date.now()));
    await show(me, pet);
    shownAt = Date.now();
    lines.push({ device: me.config.device.id, board: me.config.device.name, pet });
    heard = { text: pet.say, face: pet.face };
  }

  // Cada una piensa cómo le fue, y eso queda en su memoria.
  const transcript = lines.map((l) => `${PET_NAMES[l.pet.skin]}: ${l.pet.say}`).join("\n");
  const feelings = await Promise.all(talkers.map(async (me, meI) => {
    const other = talkers[1 - meI];
    const otherId = other.config.device.id;
    const before = memories[meI].friends[otherId];
    try {
      const r = await reflect({
        skin: me.skin, friendSkin: other.skin, transcript,
        known: before?.facts ?? [], level: relationLevel(before),
      });
      const after = remember(memories[meI], otherId, { name: PET_NAMES[other.skin], skin: other.skin, board: other.config.device.name }, r);
      saveMemory(me.config.device.id, after);
      await sendMemory(me.config, after);
      return { device: me.config.device.id, delta: r.delta, mood: r.mood, level: relationLevel(after.friends[otherId]) };
    } catch (error) {
      console.error("reflect", error);
      return { device: me.config.device.id, delta: 0, mood: memories[meI].mood, level: relationLevel(before) };
    }
  }));
  saveTalk(talkers[0].config.device.id, talkers[1].config.device.id,
    lines.map((l) => ({ device: l.device, name: PET_NAMES[l.pet.skin], text: l.pet.say, face: l.pet.face })));
  return { lines, feelings, message: `${PET_NAMES[talkers[0].skin]} y ${PET_NAMES[talkers[1].skin]} charlaron.` };
}

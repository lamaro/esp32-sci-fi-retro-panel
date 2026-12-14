import type { NextRequest } from "next/server";

import { PET_NAMES } from "@/components/pet-data";
import { liveTalk } from "@/lib/pet-live";
import { aiMode, allMemories, usage, homeSkins, lastSeen, lastTalkAt, recentTalks, relationLevel } from "@/lib/pet-memory";

// Las mascotas de cada placa: quiénes son, cómo están, qué saben de las otras y sus últimas charlas.
export async function GET(request: NextRequest) {
  // Use request-time data so the response isn't frozen at build time.
  request.headers.get("host");
  const memories = allMemories();
  const homes = homeSkins();
  const now = Date.now() / 1000;
  const pets = Object.entries(homes).map(([device, skin]) => {
    const memory = memories[device]?.skin === skin ? memories[device] : null;
    const seen = lastSeen(device);
    return {
      device,
      skin,
      name: PET_NAMES[skin],
      board: memory?.board ?? device.charAt(0).toUpperCase() + device.slice(1),
      awake: seen !== null && now - seen < 300,
      lastSeen: seen,
      mood: memory?.mood ?? null,
      thoughts: memory?.thoughts ?? [],
      friends: Object.entries(memory?.friends ?? {}).map(([id, f]) => ({
        device: id, name: f.name, affinity: f.affinity, talks: f.talks, level: relationLevel(f),
        facts: f.facts, last: f.last, lastAt: f.lastAt, pending: f.pending ?? "",
      })),
    };
  });
  const mode = aiMode();
  const last = lastTalkAt();
  const live = liveTalk();
  return Response.json({
    pets, talks: recentTalks(3), usage: usage(),
    ai: { ...mode, configured: Boolean(process.env.GROQ_API_KEY?.trim()), nextAt: mode.on ? nextTalk(Math.max((last ?? now) + mode.every * 60, now + 60)) : null },
    // La charla en curso, o la que terminó hace menos de un minuto (para ver si falló).
    live: live && (live.running || (live.endedAt && Date.now() - live.endedAt < 60000))
      ? { running: live.running, topic: live.topic, names: live.names, lines: live.lines, error: live.error, stopping: live.stop }
      : null,
  }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

// El timer de la Pi solo las pone a charlar de 9 a 23 (hora de Argentina, UTC−3):
// si la próxima cae de noche, pasa a las 9 de la mañana.
function nextTalk(at: number) {
  const local = at - 3 * 3600;
  const hour = Math.floor((local % 86400) / 3600);
  if (hour >= 9 && hour < 23) return at;
  const day = Math.floor(local / 86400) + (hour >= 23 ? 1 : 0);
  return day * 86400 + 9 * 3600 + 3 * 3600;
}

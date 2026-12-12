import type { NextRequest } from "next/server";

import { PET_NAMES } from "@/components/pet-data";
import { allMemories, homeSkins, lastSeen, recentTalks, relationLevel } from "@/lib/pet-memory";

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
      friends: Object.entries(memory?.friends ?? {}).map(([id, f]) => ({
        device: id, name: f.name, affinity: f.affinity, talks: f.talks, level: relationLevel(f),
        facts: f.facts, last: f.last, lastAt: f.lastAt,
      })),
    };
  });
  return Response.json({ pets, talks: recentTalks(3) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}

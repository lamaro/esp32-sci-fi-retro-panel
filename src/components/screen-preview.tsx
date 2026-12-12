// Réplica en SVG de la pantalla ST7735 de 128 × 128. Las coordenadas siguen a
// display_ui.py; los colores son los que se ven en la pantalla real.
import { SPRITES, wrapSay, type PetState } from "./pet-data";

export type SceneId =
  | "status" | "sunset" | "colors" | "animation" | "console"
  | "hacker" | "fatal" | "weather" | "forecast" | "pet" | "life" | "random";

export type PreviewMode = SceneId | "text" | "offline" | "idle";

const C = {
  navy: "#10182a", blue: "#24306b", purple: "#473575", rose: "#a85974",
  teal: "#0aa0a8", green: "#2eae62", yellow: "#ffe26d", sun: "#ffd069",
  orange: "#ff7a00", pink: "#f957a7", cobalt: "#3b6cdc", violet: "#30295e",
  term: "#3dfc35", termBg: "#020802", red: "#e00000", white: "#ffffff",
  cyan: "#63e4e9", gray: "#8a8c92", dark: "#1a1f2e",
};

// Texto con la fuente del panel: escala 1 ≈ glifo de 5 × 7.
function T({ x, y, s = 1, fill = C.white, anchor, children }: {
  x: number; y: number; s?: number; fill?: string; anchor?: "middle" | "end"; children: React.ReactNode;
}) {
  return (
    <text x={x} y={y + 7 * s} fill={fill} fontSize={9.2 * s} textAnchor={anchor}
      fontFamily="var(--font-geist-mono), monospace" fontWeight={600} letterSpacing={-0.2 * s}>
      {children}
    </text>
  );
}

export type WeatherData = {
  temp: number; feels: number | null; hum: number | null; code: number; day: boolean;
  max: number | null; min: number | null; rain: number | null; time: string;
  days?: { weekday: string; date: number; code: number; max: number; min: number | null; rain: number | null }[];
};

// Ícono chico del pronóstico, como small_icon() en display_ui.py.
function SmallIcon({ code, cx, cy }: { code: number; cx: number; cy: number }) {
  const clear = code <= 1;
  const partly = code === 2;
  const fog = code === 45 || code === 48;
  const rain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
  const snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const storm = code >= 95;
  if (clear) return <circle cx={cx} cy={cy} r="7" fill={C.yellow} />;
  if (fog) return <>{[20, 24, 18].map((w, i) => <rect key={i} x={cx - w / 2} y={cy - 6 + i * 5} width={w} height="2" fill={C.gray} />)}</>;
  const color = storm ? "#4a5060" : rain ? "#8a8c92" : partly ? C.white : "#c6c9d2";
  return <>
    {partly && <circle cx={cx + 4} cy={cy - 4} r="5" fill={C.yellow} />}
    <circle cx={cx - 6} cy={cy + 2} r="4" fill={color} />
    <circle cx={cx + 1} cy={cy - 1} r="6" fill={color} />
    <circle cx={cx + 7} cy={cy + 2} r="4" fill={color} />
    <rect x={cx - 10} y={cy + 2} width="21" height="5" fill={color} />
    {rain && [-6, 0, 6].map((x) => <rect key={x} x={cx + x} y={cy + 9} width="2" height="3" fill="#3d9fff" />)}
    {snow && [-6, 0, 6].map((x) => <rect key={x} x={cx + x - 1} y={cy + 10} width="3" height="1" fill={C.white} />)}
    {storm && <rect x={cx} y={cy + 8} width="3" height="6" fill={C.yellow} />}
  </>;
}

// Colores RGB565 de pet_ui.py, pasados a hex.
const P = {
  eye: "#52e6ff", bubble: "#eeefee", bubbleInk: "#101418", pink: "#ff3031", red: "#ff0000",
  sky: "#39b2ff", gray: "#848284", yellow: "#ffff00", slate: "#424142", white: "#ffffff",
  grass: "#285a46", soil: "#0a1814", pebble: "#1e4637",
};

function Heart({ cx, cy, s, fill }: { cx: number; cy: number; s: number; fill: string }) {
  return <>
    <circle cx={cx - s} cy={cy - s / 2} r={s + 0.5} fill={fill} />
    <circle cx={cx + s} cy={cy - s / 2} r={s + 0.5} fill={fill} />
    <polygon points={`${cx - 2 * s - 0.5},${cy - 1} ${cx + 2 * s + 1.5},${cy - 1} ${cx + 0.5},${cy + 2 * s}`} fill={fill} />
  </>;
}

// Media corona de grosor t (^ arriba, u abajo), como arc() en pet_ui.py.
function Arc({ cx, cy, r, t, upper, color }: { cx: number; cy: number; r: number; t: number; upper: boolean; color: string }) {
  const rr = r - t / 2 + 0.5;
  return <path d={`M ${cx - rr + 0.5} ${cy + 0.5} A ${rr} ${rr} 0 0 ${upper ? 1 : 0} ${cx + rr + 0.5} ${cy + 0.5}`}
    fill="none" stroke={color} strokeWidth={t} shapeRendering="auto" />;
}

function Line({ x0, y0, x1, y1, t, color }: { x0: number; y0: number; x1: number; y1: number; t: number; color: string }) {
  return <line x1={x0 + t / 2} y1={y0 + t / 2} x2={x1 + t / 2} y2={y1 + t / 2} stroke={color} strokeWidth={t} strokeLinecap="square" shapeRendering="auto" />;
}

function Bubble({ say, top, tailX, tailUp }: { say: string; top: number; tailX: number; tailUp: boolean }) {
  const lines = wrapSay(say);
  const h = lines.length === 1 ? 18 : 28;
  return <>
    <rect x="2" y={top} width="124" height={h} rx="6" fill={P.bubble} />
    {tailUp
      ? <polygon points={`${tailX - 5},${top} ${tailX + 5},${top} ${tailX},${top - 5}`} fill={P.bubble} />
      : <polygon points={`${tailX - 5},${top + h} ${tailX + 5},${top + h} ${tailX},${top + h + 5}`} fill={P.bubble} />}
    {lines.map((line, i) => (
      <T key={i} x={64} y={top + (lines.length === 1 ? 5 : 4) + i * 10} s={0.95} fill={P.bubbleInk} anchor="middle">{line}</T>
    ))}
  </>;
}

// El personaje de cuerpo entero, quieto en el centro (draw_pet_body en pet_ui.py).
function PetBody({ pet }: { pet: PetState & { skin: "alien" | "human" } }) {
  const sk = SPRITES[pet.skin];
  const face = pet.face;
  const s = 3;
  const x0 = 46;
  const y0 = 117 - sk.rows.length * s + (face === "sad" ? 1 : 0);
  const px = (cx: number, cy: number, color: string, key: string) =>
    <rect key={key} x={x0 + cx * s} y={y0 + cy * s} width={s} height={s} fill={color} />;
  const out: React.ReactNode[] = [];
  sk.rows.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== ".") out.push(px(c, r, sk.pal[ch], `b${r}-${c}`)); }));
  const sh = sk.shoulder, arm = sk.pal[sk.arm], hand = sk.pal[sk.hand];
  const up = face === "surprised";
  const upL = up || face === "happy";
  [[2, 1, 0, upL], [9, 10, 11, up]].forEach(([ax, ox, ex2, u], side) => {
    const a = ax as number, o = ox as number, e = ex2 as number;
    if (u) out.push(px(a, sh, arm, `a${side}0`), px(o, sh - 1, arm, `a${side}1`), px(e, sh - 2, arm, `a${side}2`), px(e, sh - 3, hand, `a${side}3`));
    else out.push(px(a, sh, arm, `a${side}0`), px(a, sh + 1, arm, `a${side}1`), px(a, sh + 2, arm, `a${side}2`), px(a, sh + 3, hand, `a${side}3`));
  });
  sk.eyes.forEach(([ex, ey, w, h], i) => {
    const left = i === 0;
    const k = `e${i}`;
    if ((face === "happy" || face === "love") && !(face === "love" && w >= 3)) {
      out.push(px(left ? ex - 1 : ex + w, ey + 1, sk.ink, `${k}a`));
      for (let j = 0; j < w; j++) out.push(px(ex + j, ey, sk.ink, `${k}b${j}`));
      if (w > 1) out.push(px(left ? ex + w : ex - 1, ey + 1, sk.ink, `${k}c`));
    } else if (face === "love") {
      [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1], [1, 2]].forEach(([cx, cy], j) => out.push(px(ex + cx, ey + cy, P.red, `${k}h${j}`)));
    } else if (face === "sleepy") {
      for (let j = 0; j < w; j++) out.push(px(ex + j, ey + h - 1, sk.ink, `${k}z${j}`));
      if (w === 1) out.push(px(left ? ex - 1 : ex + 1, ey + h - 1, sk.ink, `${k}zz`));
    } else if (face === "thinking") {
      for (let j = 0; j < w; j++) out.push(px(ex + j, ey, sk.ink, `${k}t${j}`));
    } else {
      for (let j = 0; j < w; j++) for (let q = 0; q < h; q++) out.push(px(ex + j, ey + q, sk.ink, `${k}o${j}${q}`));
      if (w >= 3) out.push(px(ex, ey, P.white, `${k}w`));
    }
    if (face === "angry" || face === "sad") {
      const color = face === "angry" ? P.red : sk.ink;
      for (let j = 0; j <= w; j++) {
        const dy = Math.floor((j * 2) / (w + 1));
        const bx = left ? ex - 1 + j : ex + w - j;
        out.push(px(bx, face === "angry" ? ey - 2 + dy : ey - 1 - dy, color, `${k}br${j}`));
      }
    } else if (face === "surprised") {
      for (let j = 0; j < w; j++) out.push(px(ex + j, ey - 2, sk.ink, `${k}s${j}`));
    }
  });
  if (face === "happy" || face === "love") sk.cheeks.forEach(([cx, cy], i) => out.push(px(cx, cy, P.pink, `c${i}`)));
  const [mx, my] = sk.mouth;
  const shape = face === "happy" || face === "love" ? [[-1, 0], [0, 1], [1, 1], [2, 0]]
    : face === "sad" || face === "angry" ? [[-1, 1], [0, 0], [1, 0], [2, 1]]
    : face === "surprised" ? [[0, 0], [1, 0], [0, 1], [1, 1]]
    : face === "thinking" ? [[1, 0], [2, 0]] : [[0, 0], [1, 0]];
  shape.forEach(([cx, cy], i) => out.push(px(mx + cx, my + cy, face === "surprised" ? sk.lips : sk.ink, `m${i}`)));
  const hx = x0 + 18, hy = y0;
  return <>
    <rect width="128" height="128" fill="#000" />
    {[[14, 44], [40, 58], [102, 50], [120, 70], [70, 40], [26, 84], [112, 92]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={P.slate} />)}
    <rect y="117" width="128" height="1" fill={P.grass} />
    <rect y="118" width="128" height="10" fill={P.soil} />
    {out}
    {face === "sad" && <rect x={x0 + sk.eyes[0][0] * s} y={y0 + (sk.eyes[0][1] + sk.eyes[0][3]) * s} width={s} height={s} fill={P.sky} />}
    {face === "sleepy" && <><T x={hx + 14} y={hy - 8} s={1.45} fill={P.sky}>Z</T><T x={hx + 24} y={hy - 15} s={0.75} fill={P.sky}>Z</T></>}
    {face === "surprised" && <T x={hx + 18} y={hy - 6} s={1.45} fill={P.yellow}>!</T>}
    {face === "love" && <><Heart cx={hx - 14} cy={hy - 6} s={2} fill={P.pink} /><Heart cx={hx + 16} cy={hy - 12} s={3} fill={P.red} /></>}
    {face === "angry" && <><circle cx={hx - 12} cy={hy - 4} r="2" fill={P.gray} /><circle cx={hx + 12} cy={hy - 7} r="3" fill={P.gray} /></>}
    {face === "thinking" && <circle cx={hx + 14} cy={hy - 4} r="1.5" fill={P.sky} />}
    {pet.say && <Bubble say={pet.say} top={2} tailX={hx} tailUp={false} />}
  </>;
}

// La carita sola (draw_pet_face en pet_ui.py).
function PetFaceScreen({ pet }: { pet: PetState }) {
  const face = pet.face;
  const talk = Boolean(pet.say);
  const cy = talk ? 40 : 50;
  const my = cy + 30;
  const lx = 40, rx = 88;
  const parts: React.ReactNode[] = [];
  if (face === "happy") {
    parts.push(<Arc key="l" cx={lx} cy={cy + 6} r={12} t={5} upper color={P.eye} />, <Arc key="r" cx={rx} cy={cy + 6} r={12} t={5} upper color={P.eye} />,
      <circle key="c1" cx="20" cy={cy + 14} r="5" fill={P.pink} />, <circle key="c2" cx="108" cy={cy + 14} r="5" fill={P.pink} />,
      <Arc key="m" cx={64} cy={my - 8} r={14} t={4} upper={false} color={P.eye} />);
  } else if (face === "love") {
    parts.push(<Heart key="l" cx={lx} cy={cy - 2} s={6} fill={P.pink} />, <Heart key="r" cx={rx} cy={cy - 2} s={6} fill={P.pink} />,
      <Arc key="m" cx={64} cy={my - 6} r={11} t={4} upper={false} color={P.eye} />);
  } else if (face === "sleepy") {
    parts.push(<Arc key="l" cx={lx} cy={cy - 2} r={11} t={3} upper={false} color={P.eye} />, <Arc key="r" cx={rx} cy={cy - 2} r={11} t={3} upper={false} color={P.eye} />,
      <circle key="m" cx="64" cy={my} r="3" fill="none" stroke={P.eye} strokeWidth="2" />,
      <T key="z" x={98} y={talk ? 14 : 20} s={1.45} fill={P.sky}>Z</T>, <T key="z2" x={114} y={talk ? 6 : 12} s={0.75} fill={P.sky}>Z</T>);
  } else {
    let w = face === "surprised" ? 26 : 22, h = face === "surprised" ? 32 : 26;
    const dx = face === "thinking" ? 5 : 0;
    let dy = face === "thinking" ? -5 : 0;
    if (face === "sad" || face === "angry") { h = 22; dy = 3; }
    w = Math.max(w, 0);
    for (const x of [lx, rx]) parts.push(<rect key={`e${x}`} x={x + dx - w / 2} y={cy + dy - h / 2} width={w} height={h} rx="8" fill={P.eye} />);
    if (face === "sad") {
      parts.push(<Line key="b1" x0={26} y0={cy - 10} x1={50} y1={cy - 17} t={3} color={P.eye} />, <Line key="b2" x0={78} y0={cy - 17} x1={102} y1={cy - 10} t={3} color={P.eye} />,
        <Arc key="m" cx={64} cy={my + 10} r={12} t={4} upper color={P.eye} />, <circle key="tear" cx="30" cy={cy + 20} r="3" fill={P.sky} />);
    } else if (face === "angry") {
      parts.push(<polygon key="k1" points={`20,${cy - 22} 58,${cy - 22} 58,${cy - 2} 20,${cy - 16}`} fill="#000" />,
        <polygon key="k2" points={`70,${cy - 22} 108,${cy - 22} 108,${cy - 16} 70,${cy - 2}`} fill="#000" />,
        <Line key="b1" x0={26} y0={cy - 13} x1={52} y1={cy - 4} t={4} color={P.red} />, <Line key="b2" x0={76} y0={cy - 4} x1={102} y1={cy - 13} t={4} color={P.red} />,
        <Arc key="m" cx={64} cy={my + 9} r={10} t={4} upper color={P.eye} />);
    } else if (face === "surprised") {
      parts.push(<Arc key="b1" cx={lx} cy={cy - 18} r={12} t={3} upper color={P.eye} />, <Arc key="b2" cx={rx} cy={cy - 18} r={12} t={3} upper color={P.eye} />,
        <circle key="m" cx="64" cy={my + 2} r="6.5" fill="none" stroke={P.eye} strokeWidth="3" />);
    } else if (face === "thinking") {
      parts.push(<Line key="b" x0={rx - 6} y0={cy - 24} x1={rx + 14} y1={cy - 28} t={3} color={P.eye} />,
        <rect key="m" x="66" y={my} width="16" height="3" fill={P.eye} />, <circle key="d" cx="100" cy={talk ? 10 : 14} r="2" fill={P.sky} />);
    } else {
      parts.push(<Arc key="m" cx={64} cy={my - 6} r={8} t={3} upper={false} color={P.eye} />);
    }
  }
  return <>
    <rect width="128" height="128" fill="#000" />
    {parts}
    {talk && <Bubble say={pet.say} top={95} tailX={64} tailUp />}
  </>;
}

// Como draw_signal() en la placa: barras, dBm y una palabra según la señal Wi-Fi.
export function signal(rssi?: number) {
  if (rssi === undefined) return { bars: 0, color: C.gray, word: "midiendo" };
  if (rssi >= -60) return { bars: 4, color: C.term, word: "muy buena" };
  if (rssi >= -67) return { bars: 3, color: C.term, word: "buena" };
  if (rssi >= -75) return { bars: 2, color: C.yellow, word: "justa" };
  return { bars: 1, color: C.orange, word: "débil" };
}

function Signal({ rssi }: { rssi?: number }) {
  const { bars, color, word } = signal(rssi);
  return <>
    {[0, 1, 2, 3].map((i) => <rect key={i} x={10 + i * 5} y={60 - i * 4} width="3" height={4 + i * 4} fill={i < bars ? color : "#424142"} />)}
    <T x={34} y={47} s={1.45}>{rssi === undefined ? "--" : rssi} DBM</T>
    <T x={34} y={62} fill={color}>{rssi === undefined ? "MIDIENDO" : `SENAL ${word.toUpperCase().replace("É", "E")}`}</T>
  </>;
}

type SceneProps = { mode: PreviewMode; ip?: string; rssi?: number; city?: string; lines?: string[]; weather?: WeatherData | null; pet?: PetState };

function Scene({ mode, ip, rssi, city, lines, weather, pet }: SceneProps) {
  switch (mode) {
    case "pet":
    case "life": {
      const shown = pet ?? { skin: "alien" as const, face: "neutral" as const, say: "" };
      return shown.skin === "face" ? <PetFaceScreen pet={shown} /> : <PetBody pet={{ ...shown, skin: shown.skin }} />;
    }
    case "status":
      return <>
        <rect width="128" height="128" fill={C.navy} />
        <rect width="128" height="5" fill={C.green} />
        <T x={10} y={15} s={1.45}>ESP32 ONLINE</T>
        <rect x="10" y="39" width="108" height="1" fill={C.teal} />
        <Signal rssi={rssi} />
        <T x={10} y={79}>IP LOCAL</T>
        <T x={10} y={94} fill={C.teal}>{ip || "0.0.0.0"}</T>
        <T x={10} y={113}>NEXTJS READY</T>
      </>;
    case "sunset":
      return <>
        <rect width="128" height="55" fill={C.navy} />
        <rect y="55" width="128" height="30" fill={C.purple} />
        <rect y="85" width="128" height="43" fill={C.violet} />
        {[[12, 10], [30, 24], [52, 8], [104, 14], [118, 34], [70, 30]].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" fill={C.white} />
        ))}
        <circle cx="91" cy="62" r="20" fill={C.sun} />
        <rect y="80" width="128" height="48" fill={C.dark} />
        <rect x="69" y="86" width="45" height="3" fill={C.orange} />
        <rect x="74" y="93" width="35" height="3" fill={C.orange} />
        <rect x="80" y="100" width="23" height="2" fill={C.rose} />
        <T x={12} y={113}>SUNSET DEMO</T>
      </>;
    case "colors":
      return <>
        {[C.pink, C.yellow, C.cobalt, C.violet, C.teal, C.orange].map((color, i) => (
          <rect key={color} x={(i % 2) * 64} y={Math.floor(i / 2) * 32} width="64" height="32" fill={color} />
        ))}
        <rect y="96" width="128" height="32" fill={C.navy} />
        <T x={64} y={106} s={1.45} anchor="middle">RGB565 TEST</T>
      </>;
    case "animation":
      return <>
        <rect width="128" height="94" fill={C.navy} />
        <rect y="94" width="128" height="18" fill={C.purple} />
        <rect y="112" width="128" height="16" fill={C.dark} />
        <rect y="112" width="128" height="1" fill={C.teal} />
        <g className="preview-orb">
          <circle cx="34" cy="92" r="10" fill={C.yellow} stroke={C.cyan} strokeWidth="3" />
        </g>
      </>;
    case "console":
      return <>
        <rect width="128" height="128" fill={C.termBg} />
        <rect width="128" height="10" fill={C.term} />
        <T x={3} y={1.5} s={0.85} fill={C.termBg}>MICROPYTHON 1.29</T>
        {[">>> import main", "wifi: connected", "api: listening :80", "display: st7735", "scene: console", ">>> _"].map((line, i) => (
          <T key={line} x={4} y={18 + i * 14} s={0.95} fill={C.term}>{line}</T>
        ))}
      </>;
    case "hacker":
      return <>
        <rect width="128" height="128" fill={C.termBg} />
        {["$ ssh root@node-7", "ACCESS GRANTED", "3F9A 4B1C D29E", "77C0 E15A 09B4", "A1D3 5F62 C8E0", "DECR [######  ]"].map((line, i) => (
          <T key={line} x={4} y={8 + i * 14} s={0.95} fill={C.term}>{line}</T>
        ))}
        <rect x="4" y="100" width="72" height="5" fill={C.term} />
        <rect x="76" y="100" width="48" height="5" fill="#0d3a0d" />
        <T x={4} y={112} s={0.95} fill={C.term}>60%</T>
      </>;
    case "fatal":
      return <>
        <rect width="128" height="128" fill={C.red} />
        <g className="preview-fatal">
          <T x={64} y={24} s={3.3} fill="#000" anchor="middle">FATAL</T>
          <T x={64} y={58} s={3.3} fill="#000" anchor="middle">ERROR</T>
        </g>
        <T x={64} y={102} s={0.95} fill="#000" anchor="middle">SYSTEM HALTED</T>
      </>;
    case "weather": {
      const w = weather;
      const n = (v?: number | null) => (v === undefined || v === null ? "--" : String(Math.round(v)));
      const code = w?.code ?? 0;
      const rainy = code >= 51;
      const cloudy = code >= 2;
      return <>
        <rect width="128" height="128" fill={C.navy} />
        <rect width="128" height="11" fill={C.teal} />
        <T x={4} y={2} s={0.95}>{(city || "BUENOS AIRES").slice(0, 20)}</T>
        {w && !w.day && !cloudy
          ? <circle cx="28" cy="38" r="12" fill="#d8dbe6" />
          : <circle cx={cloudy ? 22 : 28} cy={cloudy ? 32 : 38} r={cloudy ? 9 : 13} fill={C.yellow} />}
        {cloudy && <>
          <rect x="14" y="38" width="34" height="12" rx="6" fill="#c6c9d2" />
          <circle cx="30" cy="38" r="8" fill="#c6c9d2" />
        </>}
        {rainy && [18, 28, 38].map((x) => <rect key={x} x={x} y="54" width="2" height="5" fill="#3d9fff" />)}
        <T x={122} y={18} s={3.6} anchor="end">{n(w?.temp)}°</T>
        <T x={122} y={52} s={0.95} fill={C.gray} anchor="end">ST {n(w?.feels)}°</T>
        <rect x="6" y="75" width="116" height="1" fill={C.teal} />
        <T x={6} y={82} s={0.95}>MAX {n(w?.max)}  MIN {n(w?.min)}</T>
        <T x={6} y={95} s={0.95}>HUMEDAD {n(w?.hum)}%</T>
        <T x={6} y={108} s={0.95}>PROB LLUVIA {n(w?.rain)}%</T>
      </>;
    }
    case "forecast": {
      const days = weather?.days?.length ? weather.days : null;
      return <>
        <rect width="128" height="128" fill={C.navy} />
        <rect width="128" height="11" fill={C.teal} />
        <T x={64} y={2} s={0.95} fill={C.navy} anchor="middle">{(city || "BUENOS AIRES").slice(0, 20)}</T>
        {[0, 1, 2].map((i) => {
          const day = days?.[i];
          const cx = i * 43 + 21;
          const n = (v?: number | null) => (v === undefined || v === null ? "--" : String(Math.round(v)));
          return <g key={i}>
            {i > 0 && <rect x={i * 43 - 1} y="15" width="1" height="92" fill="#4a5060" />}
            <T x={cx} y={16} s={0.95} anchor="middle">{day ? `${day.weekday} ${day.date}` : "---"}</T>
            {day ? <SmallIcon code={day.code} cx={cx} cy={38} /> : <rect x={cx - 10} y={34} width="20" height="8" fill="#4a5060" />}
            <T x={cx} y={56} s={1.6} anchor="middle">{`${n(day?.max)}°`}</T>
            <T x={cx} y={71} s={0.95} fill={C.teal} anchor="middle">{n(day?.min)}</T>
            <T x={cx} y={85} s={0.95} fill="#3d9fff" anchor="middle">{day?.rain === null || day?.rain === undefined ? "--" : `${day.rain}%`}</T>
          </g>;
        })}
        <rect x="6" y="106" width="116" height="1" fill={C.teal} />
        <T x={4} y={114} s={0.95} fill={C.teal}>PRONOSTICO</T>
        <T x={124} y={114} s={0.95} fill={C.teal} anchor="end">{weather?.time || "--:--"}</T>
      </>;
    }
    case "random":
      return <>
        <rect width="64" height="64" fill={C.navy} />
        <rect x="64" width="64" height="64" fill={C.purple} />
        <rect y="64" width="64" height="64" fill={C.termBg} />
        <rect x="64" y="64" width="64" height="64" fill={C.red} />
        <rect width="64" height="3" fill={C.green} />
        <circle cx="96" cy="34" r="12" fill={C.sun} />
        <T x={6} y={74} s={0.95} fill={C.term}>{">>> _"}</T>
        <rect x="40" y="40" width="48" height="48" fill={C.navy} />
        <T x={64} y={47} s={3.3} anchor="middle">?</T>
      </>;
    case "text": {
      const shown = lines && lines.length ? lines : ["VISTA PREVIA"];
      const top = shown.length === 1 ? 54 : 44;
      return <>
        <rect width="128" height="128" fill={C.navy} />
        {shown.map((line, i) => (
          <T key={i} x={64} y={top + i * 20} s={1.45} anchor="middle">{line}</T>
        ))}
      </>;
    }
    case "offline":
      return <>
        <rect width="128" height="128" fill="#050507" />
        <T x={64} y={58} s={1} fill={C.gray} anchor="middle">SIN SEÑAL</T>
      </>;
    default:
      return <>
        <rect width="128" height="128" fill={C.navy} />
        <T x={64} y={58} s={1} fill={C.gray} anchor="middle">EN ESPERA</T>
      </>;
  }
}

export function ScreenPreview({ size = 256, label, animate = false, ...scene }: SceneProps & {
  size?: number; label?: string; animate?: boolean;
}) {
  return (
    <svg className="screen" data-ui data-animate={animate || undefined} width={size} height={size}
      viewBox="0 0 128 128" shapeRendering="crispEdges" role={label ? "img" : undefined}
      aria-label={label} aria-hidden={label ? undefined : true}>
      <Scene {...scene} />
    </svg>
  );
}

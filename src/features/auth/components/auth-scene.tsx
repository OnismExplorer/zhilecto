/**
 * The valley behind the sign-in stage, in two lights. 晨 (sign in): the sun just clearing the far
 * ridges, rays fanning up through the haze, mist in the valleys and seeds of light drifting up.
 * 夜 (sign up): the same valley after dark — the sun sinks behind the ridges as the moon rises,
 * stars come out and the Plough (北斗) draws itself star by star: 点滴微光，连成星图.
 *
 * One SVG serves both; `night` flips a data attribute and CSS (src/styles/auth.css) carries every
 * layer across — colours, the sun and moon, stars, constellation lines — so a switch midway
 * reverses smoothly from wherever it is.
 */

// Field stars: a fixed scatter (seeded, so server and client agree), denser towards the zenith.
const STARS = (() => {
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: 54 }, (_, i) => {
    const y = 90 + Math.pow(rnd(), 1.5) * 420;
    return { x: Math.round(rnd() * 600), y: Math.round(y), r: Math.round((0.5 + rnd() * rnd() * 1.1) * 10) / 10, d: Math.round(rnd() * 900), tw: i % 4 === 0 };
  });
})();

// The Plough, handle first, so the line is drawn from Alkaid towards the bowl.
const PLOUGH: [number, number][] = [
  [334, 196], // 摇光 Alkaid
  [282, 166], // 开阳 Mizar
  [238, 172], // 玉衡 Alioth
  [186, 180], // 天权 Megrez
  [112, 152], // 天枢 Dubhe
  [118, 208], // 天璇 Merak
  [178, 228], // 天玑 Phecda
  [186, 180], // back to 天权: the bowl closes
];
// A smaller figure low in the east (织女 and her loom).
const LYRA: [number, number][] = [
  [470, 318],
  [452, 350],
  [474, 384],
  [500, 372],
  [490, 338],
  [470, 318],
];
const VEGA: [number, number] = [482, 290];

const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");

const MOTES = [
  [18, 72, 1.6, 0],
  [31, 80, 1.2, 1.8],
  [52, 68, 1.4, 3.2],
  [64, 76, 1.1, 0.9],
  [82, 66, 1.5, 2.5],
  [42, 86, 1.1, 4.4],
  [74, 84, 1.3, 5.6],
];
const FIREFLIES = [
  [84, 598, 0],
  [132, 626, 1.4],
  [300, 690, 0.6],
  [418, 664, 2.2],
  [520, 612, 1.1],
  [566, 706, 2.8],
  [236, 770, 1.9],
  [462, 748, 0.3],
];
const RAYS = [-46, -27, -12, 4, 21, 38];
const PINES = [
  [72, 612, 0.62],
  [88, 608, 0.8],
  [104, 606, 0.66],
  [508, 640, 0.7],
  [526, 636, 0.9],
  [546, 640, 0.6],
];

export function AuthScene({ night }: { night: boolean }) {
  return (
    <svg
      className="zl-scene pointer-events-none absolute inset-0 size-full"
      data-scene={night ? "night" : "dawn"}
      viewBox="0 0 600 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="zl-sky-dawn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b382c" />
          <stop offset="0.45" stopColor="#14503d" />
          <stop offset="0.66" stopColor="#3f7656" />
          <stop offset="0.8" stopColor="#7c9a6a" />
        </linearGradient>
        <linearGradient id="zl-sky-night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#050c18" />
          <stop offset="0.42" stopColor="#0b1c2e" />
          <stop offset="0.64" stopColor="#173246" />
          <stop offset="0.8" stopColor="#2a4a57" />
        </linearGradient>
        <radialGradient id="zl-sunrise" cx="0.7" cy="0.63" r="0.6">
          <stop offset="0" stopColor="#ffe6b0" stopOpacity="0.7" />
          <stop offset="0.22" stopColor="#f2c27a" stopOpacity="0.3" />
          <stop offset="0.6" stopColor="#c99a5a" stopOpacity="0.06" />
          <stop offset="1" stopColor="#c99a5a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="zl-milky" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#b9cbe6" stopOpacity="0.16" />
          <stop offset="0.6" stopColor="#8fa6c8" stopOpacity="0.05" />
          <stop offset="1" stopColor="#8fa6c8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="zl-ray" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#fff1cf" stopOpacity="0.1" />
          <stop offset="0.55" stopColor="#fff1cf" stopOpacity="0.02" />
          <stop offset="1" stopColor="#fff1cf" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="zl-mist" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbf3df" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fbf3df" stopOpacity="0.2" />
          <stop offset="1" stopColor="#fbf3df" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="zl-halo">
          <stop offset="0.55" stopColor="#ffd98f" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ffd98f" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="zl-moon-halo">
          <stop offset="0.35" stopColor="#e9efe0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#e9efe0" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="zl-firefly">
          <stop offset="0" stopColor="#f6ffb8" stopOpacity="1" />
          <stop offset="0.35" stopColor="#d8f07a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#d8f07a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="zl-meteor" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.95" />
        </linearGradient>
        <mask id="zl-crescent">
          <rect width="600" height="900" fill="#fff" />
          <circle cx="482" cy="172" r="24" fill="#000" />
        </mask>
      </defs>

      {/* Sky: day under night, the night fading in over it. */}
      <rect width="600" height="900" fill="url(#zl-sky-dawn)" />
      <rect className="zl-scene-sunrise" width="600" height="900" fill="url(#zl-sunrise)" />
      <g className="zl-scene-night">
        <rect width="600" height="900" fill="url(#zl-sky-night)" />
        <ellipse cx="330" cy="250" rx="380" ry="70" fill="url(#zl-milky)" transform="rotate(-24 330 250)" />
      </g>

      <g className="zl-scene-stars">
        {STARS.map((s, i) => (
          <circle key={i} className={s.tw ? "zl-star zl-star-tw" : "zl-star"} cx={s.x} cy={s.y} r={s.r} style={{ "--d": `${s.d}ms` } as React.CSSProperties} />
        ))}
      </g>
      <g className="zl-scene-figures">
        <path className="zl-figure" d={path(PLOUGH)} pathLength={1} />
        <path className="zl-figure zl-figure-2" d={path(LYRA)} pathLength={1} />
        {PLOUGH.slice(0, 7).map(([x, y], i) => (
          <circle key={i} className="zl-figure-star" cx={x} cy={y} r={i === 4 ? 2.6 : 2.1} style={{ "--d": `${560 + i * 120}ms` } as React.CSSProperties} />
        ))}
        {LYRA.slice(0, 5).map(([x, y], i) => (
          <circle key={i} className="zl-figure-star" cx={x} cy={y} r={1.6} style={{ "--d": `${1200 + i * 90}ms` } as React.CSSProperties} />
        ))}
        <circle className="zl-figure-star zl-vega" cx={VEGA[0]} cy={VEGA[1]} r={2.8} style={{ "--d": "1150ms" } as React.CSSProperties} />
      </g>
      <line className="zl-meteor" x1="0" y1="0" x2="120" y2="0" stroke="url(#zl-meteor)" strokeWidth="1.6" strokeLinecap="round" />

      {/* The moon rises from behind the ridges as the sun goes down behind them. */}
      <g className="zl-scene-moon">
        <circle cx="470" cy="182" r="70" fill="url(#zl-moon-halo)" />
        <circle cx="470" cy="182" r="26" fill="#f3efd9" mask="url(#zl-crescent)" />
      </g>
      <g className="zl-scene-sun">
        <g className="zl-rays-sway" style={{ transformOrigin: "420px 568px" }}>
          {RAYS.map((a) => (
            <path key={a} d="M420 560 408 160h24z" fill="url(#zl-ray)" transform={`rotate(${a} 420 568)`} />
          ))}
        </g>
        <circle cx="420" cy="556" r="62" fill="url(#zl-halo)" />
        <circle cx="420" cy="556" r="26" fill="#fff3d2" />
      </g>

      <g className="zl-par zl-par-far">
        <path className="zl-ridge-1" d="M-40 560 60 528l46 20 70-58 58 40 44-22 74 52 52-34 64 30 54-38 78 46h40v336H-40z" />
        <rect className="zl-cloud zl-scene-mist" x="-80" y="540" width="760" height="70" fill="url(#zl-mist)" />
      </g>
      <g className="zl-par zl-par-mid">
        <path className="zl-ridge-2" d="M-40 630c40-8 110-36 156-30 40 6 54 34 100 30s70-48 118-44 62 40 108 42 74-30 100-24 44 14 58 18h40v278H-40z" />
        {PINES.map(([x, y, k]) => (
          <path
            key={x}
            className="zl-pine"
            d={`M${x} ${y - 46 * k}l${-9 * k} ${16 * k}h${4 * k}l${-8 * k} ${14 * k}h${5 * k}l${-9 * k} ${16 * k}h${34 * k}l${-9 * k} ${-16 * k}h${5 * k}l${-8 * k} ${-14 * k}h${4 * k}z`}
          />
        ))}
        <rect className="zl-cloud zl-cloud-slow zl-scene-mist" x="-80" y="640" width="760" height="80" fill="url(#zl-mist)" />
      </g>
      <g className="zl-par zl-par-near">
        <path className="zl-ridge-3" d="M-40 728c60-18 160-50 230-40s100 46 170 44 120-40 180-34 60 10 60 10h40v192H-40z" />
        <path className="zl-ridge-4" d="M-40 812c90-22 220-30 330-12s210 18 310-6h40v106H-40z" />
      </g>

      <g className="zl-scene-motes">
        {MOTES.map(([x, y, r, d], i) => (
          <circle key={i} className="zl-pollen" cx={`${x}%`} cy={`${y}%`} r={r} fill="#fff0c8" style={{ animationDelay: `${d}s` }} />
        ))}
      </g>
      <g className="zl-scene-fireflies">
        {FIREFLIES.map(([x, y, d], i) => (
          <circle key={i} className="zl-firefly" cx={x} cy={y} r="5" fill="url(#zl-firefly)" style={{ animationDelay: `${d}s` }} />
        ))}
      </g>
    </svg>
  );
}

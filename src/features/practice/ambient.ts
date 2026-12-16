/**
 * 林间专注: ambient sound made in the browser with Web Audio (no files): 细雨 (soft rain with
 * drops), 林风 (wind through trees, rising and falling) and 溪流 (a brook's bubbling). Fades in and
 * out; a two-note chime marks the end of a focus timer.
 */

export type AmbientKind = "rain" | "wind" | "stream";
export const AMBIENT_LABEL: Record<AmbientKind, string> = { rain: "细雨", wind: "林风", stream: "溪流" };

type Ambient = { setVolume: (v: number) => void; stop: () => void };

let shared: AudioContext | null = null;
function audio() {
  shared ??= new AudioContext();
  if (shared.state === "suspended") void shared.resume();
  return shared;
}

function noiseBuffer(ctx: AudioContext, brown: boolean) {
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else data[i] = white;
  }
  return buf;
}

function loop(ctx: AudioContext, buf: AudioBuffer) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.start();
  return src;
}

function lfo(ctx: AudioContext, hz: number, depth: number, target: AudioParam) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = hz;
  gain.gain.value = depth;
  osc.connect(gain).connect(target);
  osc.start();
  return osc;
}

/** Starts a sound at `volume` (0–1), faded in. */
export function startAmbient(kind: AmbientKind, volume: number): Ambient {
  const ctx = audio();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  const level = (v: number) => Math.max(0, Math.min(1, v)) * 0.6;
  master.gain.setTargetAtTime(level(volume), ctx.currentTime, 0.6);
  const nodes: AudioScheduledSourceNode[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  if (kind === "rain") {
    // The hiss of rain, a low rumble under it, and drops at random.
    const hiss = loop(ctx, noiseBuffer(ctx, false));
    const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 500 });
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 5200 });
    const g = new GainNode(ctx, { gain: 0.16 });
    hiss.connect(hp).connect(lp).connect(g).connect(master);
    const rumble = loop(ctx, noiseBuffer(ctx, true));
    const lp2 = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 260 });
    rumble.connect(lp2).connect(new GainNode(ctx, { gain: 0.5 })).connect(master);
    nodes.push(hiss, rumble);
    const dropBuf = noiseBuffer(ctx, false);
    const drop = () => {
      const t = ctx.currentTime + 0.02;
      const s = ctx.createBufferSource();
      s.buffer = dropBuf;
      const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 1800 + Math.random() * 4200, Q: 6 });
      const env = new GainNode(ctx, { gain: 0 });
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.18 + Math.random() * 0.25, t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.06);
      s.connect(bp).connect(env).connect(master);
      s.start(t, Math.random() * 3, 0.15);
      timer = setTimeout(drop, 40 + Math.random() * 160);
    };
    drop();
  } else if (kind === "wind") {
    // Wind in the trees: low noise whose colour and loudness swell slowly.
    const src = loop(ctx, noiseBuffer(ctx, true));
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 600, Q: 0.7 });
    const g = new GainNode(ctx, { gain: 0.7 });
    src.connect(lp).connect(g).connect(master);
    nodes.push(src, lfo(ctx, 0.07, 380, lp.frequency), lfo(ctx, 0.045, 0.32, g.gain));
    const leaves = loop(ctx, noiseBuffer(ctx, false));
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 3200, Q: 0.6 });
    const lg = new GainNode(ctx, { gain: 0.025 });
    leaves.connect(bp).connect(lg).connect(master);
    nodes.push(leaves, lfo(ctx, 0.11, 0.02, lg.gain));
  } else {
    // A brook: a bed of water noise and bubbling that jumps between pitches.
    const bed = loop(ctx, noiseBuffer(ctx, true));
    bed.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: 700 })).connect(new GainNode(ctx, { gain: 0.55 })).connect(master);
    const src = loop(ctx, noiseBuffer(ctx, false));
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 900, Q: 2.2 });
    src.connect(bp).connect(new GainNode(ctx, { gain: 0.22 })).connect(master);
    nodes.push(bed, src);
    const bubble = () => {
      bp.frequency.setTargetAtTime(500 + Math.random() * 1600, ctx.currentTime, 0.03);
      timer = setTimeout(bubble, 50 + Math.random() * 90);
    };
    bubble();
  }

  return {
    setVolume: (v) => master.gain.setTargetAtTime(level(v), ctx.currentTime, 0.15),
    stop: () => {
      if (timer) clearTimeout(timer);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      setTimeout(() => {
        for (const n of nodes) n.stop();
        master.disconnect();
      }, 1500);
    },
  };
}

/** A soft two-note chime (a fifth apart, the upper a little later). */
export function chime(volume = 0.6) {
  const ctx = audio();
  const t = ctx.currentTime + 0.02;
  for (const [hz, delay] of [
    [659.25, 0],
    [987.77, 0.18],
  ] as const) {
    const osc = new OscillatorNode(ctx, { type: "sine", frequency: hz });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t + delay);
    g.gain.linearRampToValueAtTime(0.22 * volume, t + delay + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 2.2);
    osc.connect(g).connect(ctx.destination);
    osc.start(t + delay);
    osc.stop(t + delay + 2.4);
  }
}

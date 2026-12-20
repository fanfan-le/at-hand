// Logical work-area coordinates of the pet's top left, excluding the temporary canopy.
export type Flight = {
  width: number;
  height: number;
  pet: [number, number];
  start: [number, number];
  home: [number, number];
};

// Capture pointerup before an asynchronous native command can see a later
// cursor position. WebView2 reports both values in logical screen pixels.
export function workAreaRelease(
  event: Pick<PointerEvent, "screenX" | "screenY">,
  display: Screen & { availLeft?: number; availTop?: number },
): [number, number] | null {
  const { availLeft, availTop } = display;
  if (availLeft == null || availTop == null) return null;
  return [event.screenX - availLeft, event.screenY - availTop];
}

export function releaseAt(f: Flight, force: boolean, reduced: boolean) {
  const { width, height, start: [x, y] } = f;
  if (!force && !reduced && y <= 28 && height >= 180 && width >= 100) return null;
  const dx = Math.min(x, width - x), dy = Math.min(y, height - y);
  const free = !force && Math.min(dx, dy) > 22;
  return {
    free,
    dock_x: !free && dx <= dy ? Number(x > width / 2) : (x + f.pet[0] / 2) / (width + f.pet[0]),
    dock_y: !free && dx > dy ? Number(y > height / 2) : (y + f.pet[1] / 2) / (height + f.pet[1]),
  };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Sample by elapsed time so skipped frames cannot change the landing position.
export function descent(f: Flight) {
  const { start, home, pet, width, height } = f;
  const inset = Math.min(width / 2, pet[0] * 0.46);
  const left = Math.max(inset, Math.min(width - inset, start[0]));
  const lift = pet[1] * 1.06;
  const drift = Math.min(54, left - inset, width - left - inset, height * 0.14);
  const glide = Math.max(1300, Math.min(2650, (height - lift) * 4.7));
  const land = 520 + glide, back = land + 460;
  const jump = back + 440, duration = jump + 550;
  const normal = { smoke: 0, spread: 0, opacity: 1, scale: 1 };
  function sample(time: number) {
    const pi = Math.PI;
    if (time < 520) {
      const t = time / 520, spread = smooth(Math.min(1, t * 1.38));
      const wave = Math.sin(pi * t);
      return { ...normal, x: mix(start[0], left, spread), y: mix(start[1], lift, spread) - 5 * Math.sin(3*pi*t) * wave,
        tilt: 5 * wave, squash: -0.06 * wave, open: spread * (1 + 0.075 * Math.sin(3*pi*t)) };
    }
    if (time < land) {
      const t = (time - 520) / glide;
      const swing = Math.sin(2*pi*t) * Math.sin(pi*t);
      return { ...normal, x: left + drift * swing, y: mix(lift, height, t - 0.075 * Math.sin(2*pi*t)),
        tilt: -11 * swing, squash: 0, open: 1 };
    }
    if (time < back) {
      const t = (time - land) / 460;
      return { ...normal, x: left, y: height - 8 * Math.sin(pi*t) ** 4, tilt: 0,
        squash: 0.21 * Math.sin(t*3.5*pi) * Math.exp(-3*t) * (1-t), open: 1 - smooth(Math.min(1, t*1.52)) };
    }
    if (time >= duration) return { ...normal, x: home[0], y: home[1], tilt: 0, squash: 0, open: 0 };
    // Jump only during the invisible interval. Both puffs fit inside a pet-sized window.
    const arriving = time >= jump;
    const t = arriving ? (time - jump) / (duration - jump) : (time - back) / (jump - back);
    const ease = (from: number, to: number) => smooth(Math.max(0, Math.min(1, (t - from) / (to - from))));
    const opacity = arriving ? ease(0.12, 0.44) : 1 - ease(0.08, 0.39);
    const pop = arriving ? 0.12 * Math.sin(Math.PI * ease(0.3, 0.87)) : 0;
    return {
      x: arriving ? home[0] : left, y: arriving ? home[1] : height,
      tilt: (arriving ? -12 : 14) * (1 - opacity), open: 0, squash: 0,
      opacity, scale: 0.26 + 0.74 * opacity + pop,
      smoke: ease(0, 0.25) * (1 - ease(0.34, 0.93)), spread: 1 - (1 - t) ** 2,
    };
  }
  return { duration, back, jump, sample };
}

// A quick toss overshoots the saved drop point, rebounds off the work area
// and settles back. Sample a damped trajectory rather than integrating per frame.
export function toss(f: Flight, velocity: [number, number]) {
  const duration = 720;
  const [vx, vy] = velocity;
  const clamp = (v: number) => Math.max(-1600, Math.min(v, 1600));
  function rebound(v: number, max: number) {
    const reflected = v < 0 ? -v * .48 : v > max ? max - (v - max) * .48 : v;
    return Math.min(max, Math.max(0, reflected));
  }
  function sample(ms: number) {
    const t = Math.min(1, Math.max(0, ms / duration));
    const arc = Math.sin(Math.PI * t) * (1 - t) ** 2;
    const inertia = arc * duration / (1000 * Math.PI);
    const [x, y] = f.start;
    return {
      x: rebound(x + clamp(vx) * inertia, f.width),
      y: rebound(y + clamp(vy) * inertia - 44 * arc, f.height),
      tilt: clamp(vx) * arc * .033,
      squash: .12 * Math.sin(4 * Math.PI * t) * (1 - t),
      open: 0, opacity: 1, scale: 1, smoke: 0, spread: 0,
    };
  }
  return { duration, back: Infinity, jump: Infinity, sample };
}

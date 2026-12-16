// Equal priorities can replace each other (e.g. a double click after a click).
const PRIORITY = { life: 0, hover: 1, reminder: 2, action: 3, motion: 4 };
export function canStart(current, next) {
  return PRIORITY[next] >= PRIORITY[current];
}

export const REMINDERS = { drink: "喝口水吧", rest: "看看远处，休息一下眼睛" };
export function minutes(value) {
  if (typeof value !== "string" && typeof value !== "number") return;
  const text = String(value);
  if (/^\d+$/.test(text) && +text >= 5 && +text <= 240) return String(Number(text));
}

export function nextDue(key, prefs, now) {
  return prefs[key] ? now + Number(prefs[key + "Every"]) * 60000 : Infinity;
}

export function isAway(seconds, previous, away) {
  if (away && (seconds < 2 || seconds < previous)) return false;
  return away || seconds >= 300;
}

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Time and velocity use the original 30 Hz tick. Sample the exact apex once.
export function fallStep(vy, gravity, ticks) {
  const apex = vy < 0 ? -vy / gravity : Infinity;
  const dt = Math.min(ticks, apex);
  return {
    dy: (vy + gravity * dt / 2) * dt,
    vy: dt === apex ? 0 : vy + gravity * dt,
    remaining: ticks - dt,
  };
}

// Grow by whole CSS pixels on quarter-step DPIs. Keep both halves of the
// horizontal expansion integral in physical pixels, even at 125%.
export function windowSize(baseW, baseH, width, height, scale) {
  const unit = Number.isInteger(scale) ? 1 : Number.isInteger(2 * scale) ? 2 : 4;
  const base = 2 * Math.ceil(baseW * scale / 2);
  const extra = (amount) => Math.round(Math.ceil(amount / unit) * unit * scale);
  return {
    base,
    width: base + 2 * extra((width - baseW) / 2),
    height: Math.round(baseH * scale) + extra(height - baseH),
  };
}

// Physical pixels. The stage stays anchored even when the wider window hits an edge.
export function placeWindow(area, size, baseWidth, centre, feet, expanded) {
  const minX = area.position.x;
  const right = minX + area.size.width;
  const maxX = right - size.width;
  const groundY = area.position.y + area.size.height - size.height;
  const cx = clamp(centre, minX + baseWidth / 2, right - baseWidth / 2);
  const x = clamp(Math.round(cx - size.width / 2), minX, maxX);
  const y = clamp(Math.round(feet - size.height), area.position.y, groundY);
  const anchorX = expanded ? cx - x : size.width / 2;
  return { x, y, minX, maxX, groundY, anchorX, height: size.height };
}

// Physical feet position. The artwork ends just above the window bottom.
export const FOOT = 2; // CSS px
export const yOn = (w, scale) => w.top + Math.round(FOOT * scale);

// Windows are front to back. Check just inside the top edge.
export function topVisible(windows, i, x) {
  const edge = windows[i];
  if (x < edge.left || x > edge.right) return false;
  const y = edge.top + 2;
  for (let j = 0; j < i; j++) {
    const w = windows[j];
    if (x >= w.left && x <= w.right && y >= w.top && y <= w.bottom) return false;
  }
  return true;
}

export function canStand(world, windows, i) {
  const w = windows[i];
  const x = world.x + world.anchorX;
  const margin = world.base * 0.2;
  if (x < w.left + margin || x > w.right - margin) return false;
  if (x < world.minX || x > world.area.position.x + world.area.size.width) return false;
  const feet = yOn(w, world.scale);
  if (feet < world.minY + world.baseHeight) return false;
  if (feet >= world.groundY + world.height - world.baseHeight * 0.25) return false;
  return topVisible(windows, i, x);
}

// Highest visible ledge crossed by the feet, even on a fast fall.
export function landingBetween(world, perch, from, to) {
  let best = null;
  perch.windows.forEach((w, i) => {
    const feet = yOn(w, world.scale);
    if (w.id === perch.skip || feet < from || feet > to) return;
    if ((!best || w.top < best.top) && canStand(world, perch.windows, i)) best = w;
  });
  return best;
}

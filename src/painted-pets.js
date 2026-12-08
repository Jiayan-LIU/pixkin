// Pixkin painted pets — hand-drawn watercolour art (generated with the owner's Codex
// subscription, cut out to transparent PNGs in src/art/ by scripts/cutout-poses.py).
// Every pose of every pet shares one frame (same scale, same ground line), so frames
// can be swapped without the pet jumping. pet.js adds breathing / bobbing / squash.
const POSES = ["blink", "happy", "sleep", "walk0", "walk1"];
const painted = (id, name, extra = {}) => ({
  id,
  name,
  src: `art/${id}_idle.png`,
  poses: Object.fromEntries(POSES.map((p) => [p, `art/${id}_${p}.png`])),
  ...extra,
});

export const PAINTED_PETS = [
  painted("penguin", "企鹅"),
  painted("bat", "蝙蝠"),
  painted("pirate", "海盗"),
  painted("fish", "鱼", { floats: true, facesLeft: true }),
];

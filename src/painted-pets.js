// Pixkin painted pets — hand-drawn watercolour art (generated with the owner's Codex
// subscription, cut out to transparent PNGs in src/art/ by scripts/cutout-poses.py).
// Every pose of every pet shares one frame (same scale, same ground line), so frames
// can be swapped without the pet jumping. pet.js adds breathing / bobbing / squash.
const POSES = [
  "blink", "happy", "sleep", "walk0", "walk1", "yawn", "look", "drag",
  "wave", "shy", "eat", "pat", "startled", "sit", "worried",
];
// Side frames face right.
const painted = (id, name, { side = false, ...extra } = {}) => {
  const poses = Object.fromEntries(POSES.map((p) => [p, `art/${id}_${p}.png`]));
  if (side) {
    poses.side = `art/${id}_side_idle.png`;
    poses.walk0 = `art/${id}_side_walk0.png`;
    poses.walk1 = `art/${id}_side_walk1.png`;
  }
  return { id, name, src: `art/${id}_idle.png`, poses, ...extra };
};

export const PAINTED_PETS = [
  painted("penguin", "企鹅", { side: true }),
  painted("bat", "蝙蝠", { side: true }),
  painted("pirate", "海盗", { side: true }),
  painted("fish", "鱼", { floats: true, facesLeft: true }),
];

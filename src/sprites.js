// Pixkin sprite sheet — original pixel art, drawn as text.
// Each frame is 16x16. One character = one pixel.
//   .  transparent      o  outline
//   b  body             s  body shade
//   e  eye              w  eye highlight
//   p  cheek
//
// Want to draw your own pet? Copy a frame, edit the letters, done.

export const PALETTE = {
  o: "#2b1d3a",
  b: "#7ee0b5",
  s: "#4fb38c",
  e: "#2b1d3a",
  w: "#ffffff",
  p: "#ff8fb1",
};

const HEAD = [
  "................",
  "..oo........oo..",
  ".obbo......obbo.",
  ".obbboooooobbbo.",
  ".obbbbbbbbbbbbo.",
  "obbbbbbbbbbbbbbo",
];

const EYES_OPEN = [
  "obbwebbbbbbwebbo",
  "obbeebbbbbbeebbo",
];

const EYES_CLOSED = [
  "obbbbbbbbbbbbbbo",
  "obbeebbbbbbeebbo",
];

const EYES_HAPPY = [
  "obbbebbbbbbebbbo",
  "obbebebbbbebebbo",
];

const LOWER = [
  "obpbbbbbbbbbbpbo",
  "obbbbbboobbbbbbo",
  "obbbbbbbbbbbbbbo",
  "osbbbbbbbbbbbbso",
  ".ossbbbbbbbbsso.",
  "..osssssssssso..",
];

const FEET_STAND = "..oo.oo..oo.oo..";
const FEET_WALK_A = "..oo......oo....";
const FEET_WALK_B = "....oo......oo..";
const EMPTY = "................";

const frame = (eyes, feet) => [...HEAD, ...eyes, ...LOWER, feet, EMPTY];

export const FRAMES = {
  idle: [frame(EYES_OPEN, FEET_STAND)],
  blink: [frame(EYES_CLOSED, FEET_STAND)],
  walk: [frame(EYES_OPEN, FEET_WALK_A), frame(EYES_OPEN, FEET_WALK_B)],
  happy: [frame(EYES_HAPPY, FEET_STAND)],
  sleep: [frame(EYES_CLOSED, FEET_STAND)],
  drag: [frame(EYES_HAPPY, FEET_WALK_A)],
};

export const SPRITE_SIZE = 16;

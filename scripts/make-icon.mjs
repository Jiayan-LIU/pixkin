// Renders the idle sprite into app-icon.png (1024x1024).
// Then `npx tauri icon app-icon.png` builds every icon size Tauri needs.
// Usage: npm run icon
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { FRAMES, PALETTE, SPRITE_SIZE } from "../src/sprites.js";

const SIZE = 1024;
const SCALE = 56;
const offset = Math.floor((SIZE - SPRITE_SIZE * SCALE) / 2);
const frame = FRAMES.idle[0];

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const pixels = Buffer.alloc(SIZE * SIZE * 4); // RGBA, starts transparent

for (let y = 0; y < SPRITE_SIZE; y++) {
  for (let x = 0; x < SPRITE_SIZE; x++) {
    const color = PALETTE[frame[y][x]];
    if (!color) continue;
    const [r, g, b] = hex(color);
    for (let dy = 0; dy < SCALE; dy++) {
      for (let dx = 0; dx < SCALE; dx++) {
        const i = ((offset + y * SCALE + dy) * SIZE + offset + x * SCALE + dx) * 4;
        pixels.set([r, g, b, 255], i);
      }
    }
  }
}

// minimal PNG encoder
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync(new URL("../app-icon.png", import.meta.url), png);
console.log("wrote app-icon.png");

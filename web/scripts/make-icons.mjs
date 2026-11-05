// Writes public/icons/icon-192.png and icon-512.png without any dependency.
// Design: accent-green square, a light "card" with a green fold line, drawn
// inside the central 60% so the same file is safe as a maskable icon.
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const ACCENT = [0x1d, 0x5c, 0x47];
const PAPER = [0xf6, 0xf3, 0xec];

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const left = Math.round(size * 0.27);
  const right = Math.round(size * 0.73);
  const top = Math.round(size * 0.3);
  const bottom = Math.round(size * 0.7);
  const radius = Math.round(size * 0.06);
  const fold = Math.round(size * 0.5);
  const thick = Math.max(2, Math.round(size * 0.02));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const inCard = x >= left && x < right && y >= top && y < bottom;
      const dx = Math.max(left + radius - x, x - (right - radius - 1), 0);
      const dy = Math.max(top + radius - y, y - (bottom - radius - 1), 0);
      const rounded = dx * dx + dy * dy <= radius * radius;
      const onFold = Math.abs(y - fold) < thick;
      const color = inCard && rounded ? (onFold ? ACCENT : PAPER) : ACCENT;
      const at = y * (size * 3 + 1) + 1 + x * 3;
      raw[at] = color[0];
      raw[at + 1] = color[1];
      raw[at + 2] = color[2];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolor
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("../public/icons/", import.meta.url), { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(new URL(`../public/icons/icon-${size}.png`, import.meta.url), png(size));
}
console.log("wrote public/icons/icon-192.png and icon-512.png");

/* eslint-disable no-console */
// Generates 4 grass tile PNGs under assets/tiles/.
// - If a reference image exists (default: assets/grass-reference.png), it slices it into a 2x2 grid and downsamples to 16x16.
// - Otherwise it generates simple placeholder grass tiles.
//
// Usage:
//   node scripts/buildGrassTiles.js [inputPath]
//
// Output:
//   assets/tiles/grass_0.png
//   assets/tiles/grass_1.png
//   assets/tiles/grass_2.png
//   assets/tiles/grass_3.png

const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_INPUT = path.join(ROOT, 'assets', 'grass-reference.png');
const OUT_DIR = path.join(ROOT, 'assets', 'tiles');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function hexToRgba(hex) {
  const v = hex.replace('#', '').trim();
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return Jimp.rgbaToInt(r, g, b, 255);
}

function setPx(img, x, y, hex) {
  img.setPixelColor(hexToRgba(hex), x, y);
}

async function generatePlaceholders() {
  ensureDir(OUT_DIR);

  // A tiny palette approximating the reference (greens + a darker edge).
  const G1 = '#9CCB4A';
  const G2 = '#8FC241';
  const G3 = '#81B639';
  const G4 = '#6FA12F';
  const D = '#5F8D2B';
  const W = '#ffffff';
  const Y = '#ffd34a';
  const P = '#ff7aa2';
  const R = '#c9b08a';

  const variants = [0, 1, 2, 3];
  for (const v of variants) {
    const img = new Jimp(16, 16, 0x00000000);

    // Grass texture.
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const n = (x * 7 + y * 11 + v * 13) % 10;
        const c = n < 3 ? G1 : n < 6 ? G2 : n < 8 ? G3 : G4;
        setPx(img, x, y, c);
      }
    }

    // Dark bottom edge (like the reference tile border).
    for (let x = 0; x < 16; x++) {
      if ((x + v) % 2 === 0) setPx(img, x, 15, D);
    }

    // Variant details.
    if (v === 0) {
      // White flowers (2 small blooms)
      setPx(img, 4, 6, W);
      setPx(img, 5, 6, W);
      setPx(img, 4, 7, W);
      setPx(img, 5, 7, W);
      setPx(img, 5, 7, Y);

      setPx(img, 9, 9, W);
      setPx(img, 10, 9, W);
      setPx(img, 9, 10, W);
      setPx(img, 10, 10, W);
      setPx(img, 10, 10, Y);
    } else if (v === 1) {
      // Tall grass + pink dots
      for (let y = 2; y <= 6; y++) {
        setPx(img, 12, y, G4);
        if (y <= 5) setPx(img, 13, y + 1, G3);
      }
      setPx(img, 10, 4, P);
      setPx(img, 9, 5, P);
    } else if (v === 2) {
      // Bush blob on left
      for (let y = 4; y <= 11; y++) {
        for (let x = 0; x <= 7; x++) {
          const dx = x - 3;
          const dy = y - 8;
          if (dx * dx + dy * dy <= 18) {
            const c = (x + y) % 3 === 0 ? G4 : (x + y) % 3 === 1 ? G3 : G2;
            setPx(img, x, y, c);
          }
        }
      }
      // Small white flower
      setPx(img, 11, 10, W);
      setPx(img, 12, 10, W);
      setPx(img, 11, 11, W);
      setPx(img, 12, 11, W);
      setPx(img, 12, 11, Y);
    } else if (v === 3) {
      // Rock on left + yellow flowers
      for (let y = 6; y <= 10; y++) {
        for (let x = 3; x <= 9; x++) {
          const dx = x - 6;
          const dy = y - 8;
          if (dx * dx + dy * dy <= 10) {
            const c = (x + y) % 3 === 0 ? '#e3d7c8' : (x + y) % 3 === 1 ? R : '#b79f80';
            setPx(img, x, y, c);
          }
        }
      }
      setPx(img, 12, 10, Y);
      setPx(img, 13, 10, Y);
      setPx(img, 12, 11, Y);
      setPx(img, 13, 11, Y);
      setPx(img, 11, 9, G4);
      setPx(img, 14, 9, G4);
    }

    const outPath = path.join(OUT_DIR, `grass_${v}.png`);
    await img.writeAsync(outPath);
  }

  console.log(`Generated placeholder tiles -> ${OUT_DIR}`);
}

async function buildFromReference(inputPath) {
  const abs = path.isAbsolute(inputPath) ? inputPath : path.join(ROOT, inputPath);
  if (!fs.existsSync(abs)) {
    console.log(`Reference image not found: ${abs}`);
    await generatePlaceholders();
    return;
  }

  ensureDir(OUT_DIR);
  const sheet = await Jimp.read(abs);
  const w = sheet.bitmap.width;
  const h = sheet.bitmap.height;

  // Expect a 2x2 grid.
  const tileW = Math.floor(w / 2);
  const tileH = Math.floor(h / 2);
  const coords = [
    { x: 0, y: 0 },
    { x: tileW, y: 0 },
    { x: 0, y: tileH },
    { x: tileW, y: tileH },
  ];

  for (let i = 0; i < 4; i++) {
    const c = coords[i];
    const tile = sheet.clone().crop(c.x, c.y, tileW, tileH);
    tile.resize(16, 16, Jimp.RESIZE_NEAREST_NEIGHBOR);
    const outPath = path.join(OUT_DIR, `grass_${i}.png`);
    await tile.writeAsync(outPath);
  }

  console.log(`Extracted grass tiles from ${abs} -> ${OUT_DIR}`);
}

async function main() {
  const input = process.argv[2] || DEFAULT_INPUT;
  await buildFromReference(input);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

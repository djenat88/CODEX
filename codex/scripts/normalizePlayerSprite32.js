/* eslint-disable no-console */

const fs = require('fs');
const path = require('path');
const { Jimp, ResizeStrategy } = require('jimp');

async function main() {
  const maybePath = process.argv[2];
  const maybeSize = process.argv[3];

  const target = maybePath
    ? path.resolve(process.cwd(), maybePath)
    : path.resolve(__dirname, '../src/assets/sprites/player32.png');

  const outSize = Math.max(1, Number(maybeSize || 32) || 32);

  if (!fs.existsSync(target)) {
    throw new Error(`Sprite not found: ${target}`);
  }

  const img = await Jimp.read(target);
  const w = img.bitmap.width;
  const h = img.bitmap.height;

  console.log(`Input: ${target}`);
  console.log(`Size: ${w}x${h}`);

  if (w === outSize && h === outSize) {
    console.log(`Already ${outSize}x${outSize}. Nothing to do.`);
    return;
  }

  const backup = target.replace(/\.png$/i, `.bak-${Date.now()}.png`);
  fs.copyFileSync(target, backup);
  console.log(`Backup: ${backup}`);

  // Pixel-art friendly downscale.
  // Jimp v1 uses ResizeStrategy constants.
  img.resize({ w: outSize, h: outSize, mode: ResizeStrategy.NEAREST_NEIGHBOR });

  await new Promise((resolve, reject) => {
    img.write(target, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
  console.log(`Wrote: ${target} (${outSize}x${outSize})`);
}

main().catch((err) => {
  const msg = err instanceof Error ? (err.stack || err.message) : String(err);
  console.error(msg);
  process.exit(1);
});

/*
  Usage:
    node scripts/makeTransparentPng.js assets/player.png assets/player-transparent.png

  What it does:
    - Makes near-white pixels transparent (simple chroma-key)
    - Keeps everything else as-is

  Notes:
    - Best results if the background is pure white.
    - Adjust THRESHOLD if you see white “halo” or missing edges.
*/

const path = require('path');

const THRESHOLD = 245; // 0..255, higher = stricter (only very-white becomes transparent)

async function main() {
  const [, , inputArg, outputArg] = process.argv;
  if (!inputArg || !outputArg) {
    console.error('Usage: node scripts/makeTransparentPng.js <input.png> <output.png>');
    process.exit(1);
  }

  let Jimp;
  try {
    Jimp = require('jimp');
  } catch (e) {
    console.error('Missing dependency: jimp');
    console.error('Run: npm install --save-dev jimp');
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), inputArg);
  const outputPath = path.resolve(process.cwd(), outputArg);

  const image = await Jimp.read(inputPath);

  image.scan(0, 0, image.bitmap.width, image.bitmap.height, function (x, y, idx) {
    const r = this.bitmap.data[idx + 0];
    const g = this.bitmap.data[idx + 1];
    const b = this.bitmap.data[idx + 2];

    // If the pixel is close to white, make it transparent.
    if (r >= THRESHOLD && g >= THRESHOLD && b >= THRESHOLD) {
      this.bitmap.data[idx + 3] = 0;
    }
  });

  await image.writeAsync(outputPath);
  console.log('Wrote:', outputPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

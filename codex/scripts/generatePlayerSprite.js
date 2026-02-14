/* eslint-disable no-console */

const path = require('path');
const { Jimp, cssColorToHex } = require('jimp');

function hex(color) {
  return cssColorToHex(color);
}

async function main() {
  const outPath = path.join(__dirname, '..', 'assets', 'player.png');

  // 32x32 transparent canvas, pixel-art sprite centered.
  const img = new Jimp({ width: 32, height: 32, color: 0x00000000 });

  const palette = {
    '.': null,
    O: hex('#141414'), // outline
    H: hex('#3B2A1A'), // hair
    S: hex('#F2C7A2'), // skin
    B: hex('#4C6FFF'), // shirt
    P: hex('#2B3B55'), // pants
    K: hex('#1B1B1B'), // shoes
    W: hex('#FFFFFF'), // highlight/eyes
  };

  const sprite16 = [
    '......OOOO......',
    '.....OHHHHO.....',
    '....OHHHHHHO....',
    '....OHSSSSHO....',
    '....OHSSWWSHO...',
    '.....OSSSSSO....',
    '.....OBBBBBO....',
    '....OBBBBBBO....',
    '....OBBWWBBO....',
    '....OBBBBBBO....',
    '.....OPPPPO.....',
    '....OPPPPPPO....',
    '....OPP..PPO....',
    '....OPP..PPO....',
    '....OKK..KKO....',
    '...OKKK..KKKO...',
  ];

  const offX = 8;
  const offY = 8;

  for (let y = 0; y < sprite16.length; y++) {
    const row = sprite16[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      const color = palette[ch];
      if (!color) continue;
      img.setPixelColor(color, offX + x, offY + y);
    }
  }

  await new Promise((resolve, reject) => {
    img.write(outPath, (err) => (err ? reject(err) : resolve()));
  });
  console.log(`Generated player sprite: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

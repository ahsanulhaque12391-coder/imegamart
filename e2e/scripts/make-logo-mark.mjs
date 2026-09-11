/**
 * Derives public/logo-mark.{png,webp} from the existing public/logo.png by
 * cropping to the red "M" mark (bounding box of brand-red pixels). The source
 * logo is not modified; this only removes its ~20% built-in whitespace so the
 * mark is legible at header size. Re-run if the brand logo changes:
 *
 *   node e2e/scripts/make-logo-mark.mjs
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const src = fs.readFileSync('public/logo.png').toString('base64');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const result = await page.evaluate(async (b64) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] > 200 && data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  const w = maxX - minX + 1, h = maxY - minY + 1;
  const outH = 192, outW = Math.round((w / h) * outH);
  const o = document.createElement('canvas');
  o.width = outW; o.height = outH;
  const octx = o.getContext('2d');
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, minX, minY, w, h, 0, 0, outW, outH);
  return { box: { minX, minY, maxX, maxY, w, h }, outW, outH, png: o.toDataURL('image/png'), webp: o.toDataURL('image/webp', 0.92) };
}, src);
fs.writeFileSync('public/logo-mark.png', Buffer.from(result.png.split(',')[1], 'base64'));
fs.writeFileSync('public/logo-mark.webp', Buffer.from(result.webp.split(',')[1], 'base64'));
console.log(JSON.stringify({ box: result.box, out: [result.outW, result.outH] }));
await browser.close();

import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require('sharp');
} catch {
  // Fall back to workspace sibling if sharp is not in local web/node_modules
  const workspaceRoot = path.resolve(fileURLToPath(import.meta.url), '../../../../FinancialApp/node_modules/sharp');
  sharp = require(workspaceRoot);
}

// The mark is a salad bowl: the bowl, half a tomato and a leaf whose vein is cut out of it, so the
// background shows through and the mark also works in one colour. It is drawn on the 192 grid at the
// size it has on a web or iOS tile. Keep MARK_PATH in step with components/ui/Brand.tsx. Every web and
// Android icon is written from here.
const MARK_PATH = 'M44.1 98.63H144.91A50.41 47.85 0 0 1 116.72 141.52V147.33H72.29V141.52A50.41 47.85 0 0 1 44.1 98.63ZM52.64 93.16A21.87 21.87 0 0 1 96.38 93.16ZM101.85 93.16C93.65 67.02 107.32 45.66 139.79 37.97C146.62 64.46 140.64 83.25 124.41 93.16L114.74 93.16L131.86 56.13L127.21 53.98L109.09 93.16Z';
// Midnight Lime's own card black and lime (--card and --primary in index.css): the icon stands for the app, so it wears its colours.
const TILE = '#121317';
const INK = '#B9DF7C';
// Adaptive launcher foreground: 108 dp on the 192 grid, of which a launcher shows the middle 72 dp.
// The safe zone is a 66 dp circle (radius 58.7 here); the mark's farthest edge sits at 48.
const LAUNCHER_SCALE = 0.655;
// Status-bar icons fill about 20 dp of their 24 dp canvas.
const STATUS_SCALE = 1.4;

const markAt = (scale, ink = INK) =>
  `<g transform="translate(96 96) scale(${scale}) translate(-96 -96)"><path d="${MARK_PATH}" fill="${ink}"/></g>`;
const canvas = (body, size = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="${size}" height="${size}">${body}</svg>`;

// Square tiles are masked by the platform (maskable PWA, iOS, Android adaptive); "any" icons carry their own corners.
const square = `<rect width="192" height="192" fill="${TILE}"/>`;
const rounded = `<rect width="192" height="192" rx="43" fill="${TILE}"/>`;
const circle = `<circle cx="96" cy="96" r="96" fill="${TILE}"/>`;

const anyIcon = canvas(rounded + markAt(1));
// The maskable safe zone is a centred circle of radius 76.8; the mark's farthest edge sits at 73.
const maskableIcon = canvas(square + markAt(1));
const legacyRound = canvas(circle + markAt(0.92));
// Android notification badges use only the alpha channel, so the badge is the bare mark.
const badge = canvas(markAt(STATUS_SCALE, '#ffffff'));

const jobs = [
  [anyIcon, 192, 'public/icon-192.png'],
  [anyIcon, 512, 'public/icon-512.png'],
  [maskableIcon, 512, 'public/icon-maskable-512.png'],
  [maskableIcon, 180, 'public/apple-touch-icon.png'],
  [badge, 96, 'public/badge-96.png'],
];

// Pre-adaptive launchers (API 24–25) use 48 dp bitmaps; API 26+ use the adaptive vectors below.
const res = 'android/app/src/main/res';
for (const [density, size] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  jobs.push([anyIcon, size, `${res}/mipmap-${density}/ic_launcher.png`], [legacyRound, size, `${res}/mipmap-${density}/ic_launcher_round.png`]);
}

for (const [source, size, out] of jobs) {
  // The artwork has two flat colours, so a palette PNG is lossless to the eye and keeps the PWA precache small.
  await sharp(Buffer.from(source)).resize(size, size).png({ palette: true, compressionLevel: 9, effort: 10 }).toFile(out);
  console.log(`wrote ${out} (${size}x${size})`);
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192">${rounded}${markAt(1)}</svg>\n`;
writeFileSync('public/icon.svg', favicon);
console.log('wrote public/icon.svg');

// A browser keeps a tab icon for days, so a changed drawing gets a changed address.
const version = createHash('sha256').update(favicon).digest('hex').slice(0, 8);
const page = readFileSync('index.html', 'utf8');
writeFileSync('index.html', page.replace(/(href="\/(?:icon\.svg|apple-touch-icon\.png))(?:\?v=\w+)?"/g, `$1?v=${version}"`));
console.log('stamped the icon links in index.html');

const vector = (dp, scale, colour) => `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="${dp}dp"
    android:height="${dp}dp"
    android:viewportWidth="192"
    android:viewportHeight="192">
    <group
        android:pivotX="96"
        android:pivotY="96"
        android:scaleX="${scale}"
        android:scaleY="${scale}">
        <path
            android:fillColor="${colour}"
            android:pathData="${MARK_PATH}" />
    </group>
</vector>
`;
// Adaptive launcher, splash, and themed-icon foreground. A themed icon takes only the shape and tints it.
writeFileSync(`${res}/drawable/nutrition_launcher_foreground.xml`, vector(108, LAUNCHER_SCALE, `#FF${INK.slice(1)}`));
// Status-bar notification icon: the bare mark, white on a transparent field as Android expects.
writeFileSync(`${res}/drawable/ic_stat_nutrition_notification.xml`, vector(24, STATUS_SCALE, '#FFFFFFFF'));
console.log('wrote Android launcher and notification vectors');

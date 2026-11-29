// Builds android-app/www from the web app in the repo root, so the Android app and the website
// always run the same index.html. Run: npm run bundle   (or npm run sync to also update android/)
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const www = path.join(__dirname, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });

for (const f of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(path.join(root, f), path.join(www, f));

// Load the native bridge before the app script, so window.EVCap exists when the app starts.
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const marker = '<link rel="manifest" href="manifest.webmanifest">';
if (!html.includes(marker)) throw new Error('index.html marker not found');
html = html.replace(marker, marker + '\n<script src="cap-bridge.js"></script>');
fs.writeFileSync(path.join(www, 'index.html'), html);

esbuild.buildSync({
  entryPoints: [path.join(__dirname, 'cap-entry.js')],
  bundle: true, format: 'iife', minify: true, target: ['chrome100'],
  outfile: path.join(www, 'cap-bridge.js'),
});
console.log('www built:', fs.readdirSync(www).join(', '));

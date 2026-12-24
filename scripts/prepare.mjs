// Turns a clean JS99'er checkout into the handheld app's source: node scripts/prepare.mjs <checkout>
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
const file = (p) => path.join(root, p);
const edit = (p, fn) => fs.writeFileSync(file(p), fn(fs.readFileSync(file(p), 'utf8')));

// 1. Take out ROMs that belong to Texas Instruments and others. The app reads the console's
//    ROMs from the person's own files instead (see system-roms.ts).
const table = (text, name, value) => {
    const pattern = new RegExp(`(${name}) = \\[[^\\]]*\\];`);
    if (!pattern.test(text)) { throw new Error(`${name} not found; JS99'er has changed`); }
    return text.replace(pattern, `$1: number[] = ${value};`);
};
const devices = 'src/app/emulator/devices/';
edit(devices + 'system.ts', (t) => ['static ROM', 'static GROM', 'static SPEECH_ROM'].reduce((s, n) => table(s, n, '[]'), t));
edit(devices + 'p-code-card.ts', (t) => table(table(t, 'PCODE_DSR_ROM', 'new Array(0x3000).fill(0)'), 'PCODE_GROM', 'new Array(0x10000).fill(0)'));
edit(devices + 'ti-fdc.ts', (t) => table(t, 'TI_FDC_DSR_ROM', 'new Array(0x2000).fill(0)'));
edit(devices + 'myarc-fdc.ts', (t) => table(t, 'MYARC_FDC_DSR_ROM', 'new Array(0x2000).fill(0)'));

// 2. Bundle only a few original games and demos by JS99'er's author, Rasmus Moustgaard.
const keep = ['Titanium', 'Road hunter', 'Bouncy', "Bouncy's obstacle course", 'Skyway', 'Raycaster demo',
    'Horizontal scrolling demo', 'Platform 2D scrolling demo', 'Isometric scrolling demo', 'Dungeon demo',
    'Light-year demo', 'Lines demo', 'Multicolor demo'];
const software = file('src/assets/software');
const index = JSON.parse(fs.readFileSync(path.join(software, 'index.json'), 'utf8'));
const all = index.items.flatMap((item) => item.items || [item]);
const items = [{type: 'ITEM', name: 'TI Basic'}, ...keep.map((name) => {
    const item = all.find((i) => i.name === name);
    if (!item) { throw new Error(`${name} not found; JS99'er has changed`); }
    return item;
})];
const files = new Set(items.filter((i) => i.url).map((i) => path.basename(i.url)));
fs.readdirSync(software).filter((f) => !files.has(f)).forEach((f) => fs.rmSync(path.join(software, f), {recursive: true}));
fs.writeFileSync(path.join(software, 'index.json'), JSON.stringify({items}));
fs.writeFileSync(file('src/assets/carts/index.json'), '[]');

// 3. No network: drop the web font and Google script, and switch the handheld interface on.
edit('src/index.html', (t) => t
    .replace(/\s*<link href="https:\/\/fonts[^>]*>/, '')
    .replace(/\s*<script src="https:\/\/apis[^>]*><\/script>/, '')
    .replace('initial-scale=1"', 'initial-scale=1, user-scalable=no"')
    .replace('<js99er></js99er>', `<js99er config='{"handheld": true, "sidePanelVisible": false, "toolbarVisible": false}'></js99er>`));

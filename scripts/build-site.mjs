import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const srcDir = path.join(root, 'site');
const outDir = path.join(root, '_site');

const hash = (file) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(srcDir, outDir, { recursive: true });

const cssHash = hash(path.join(srcDir, 'styles.css'));
const jsHash = hash(path.join(srcDir, 'main.js'));

const indexPath = path.join(outDir, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace('./styles.css', `./styles.css?v=${cssHash}`);
html = html.replace('./main.js', `./main.js?v=${jsHash}`);
fs.writeFileSync(indexPath, html);

console.log(`Built ${path.relative(root, outDir)} (styles ${cssHash}, main ${jsHash})`);

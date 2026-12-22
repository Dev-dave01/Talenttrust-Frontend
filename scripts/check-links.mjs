// Fast smoke test: every internal link in the nav and in page sources must map to an app route.
// Uses the shared logic from scripts/links.mjs.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractLinks, routeExists } from './links.mjs';

const appDir = fileURLToPath(new URL('../src/app/', import.meta.url));
const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const nav = JSON.parse(readFileSync(join(srcDir, 'lib/nav.json'), 'utf8'));

const links = new Set(nav.map((n) => n.href));
for (const file of walk(srcDir)) {
  for (const m of readFileSync(file, 'utf8').matchAll(/href=["{`]+(\/[^"#?]*)/g)) links.add(m[1]);
}
// Also extract links from router.push, router.replace, redirect, and href object properties in source files.
for (const file of walk(srcDir)) {
  const src = readFileSync(file, 'utf8');
  for (const link of extractLinks(src)) links.add(link);
}

const broken = [...links].filter((l) => !routeExists(l, appDir));
if (broken.length) {
  console.error('Broken internal links:', broken);
  process.exit(1);
}
console.log(`OK: ${links.size} internal links resolve (${[...links].join(', ')})`);

// ---------- helpers kept from original ----------
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

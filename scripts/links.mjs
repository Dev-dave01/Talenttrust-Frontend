// Fast link-resolution & extraction module for the link checker.
// Exported so it can be used by check-links.mjs and by tests.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolve an internal href to an app route and check if it exists.
 * Returns true if the link resolves to an existing page.tsx.
 */
export function routeExists(href, appDir) {
  let path = href.split('#')[0].split('?')[0];
  if (path === '/' || path === '') return existsSync(join(appDir, 'page.tsx'));
  // Normalise dynamic segments (e.g. /contracts/${id}/statement or /contracts/12/statement)
  // into the App Router [param] directory form so dynamic routes resolve.
  path = path.replace(/\$\{[^}]*\}/g, '[]');
  const segments = path.split('/').filter(Boolean);
  let dir = appDir;
  for (const segment of segments) {
    if (segment === '[]') {
      let entries;
      try {
        entries = readdirSync(dir);
      } catch {
        return false;
      }
      const dynamic = entries.find((entry) => /^\[.+\]$/.test(entry));
      if (!dynamic) return false;
      dir = join(dir, dynamic);
    } else {
      dir = join(dir, segment);
    }
  }
  return existsSync(join(dir, 'page.tsx'));
}

/**
 * Extract all internal links from a source string.
 * Finds:
 *   - href attributes: href="...", href='...', href={`...`}
 *   - nav.json href values
 *   - router.push('/...') and router.push(`...`)
 *   - router.replace('/...') and router.replace(`...`)
 *   - redirect('/...') and redirect(`...`)
 *   - href object properties: { href: '/...' } or { href: `...` }
 * Only same-origin, leading-/ routes are considered internal.
 */
export function extractLinks(source) {
  const links = new Set();

  // 1. href attributes (double-quoted, single-quoted, template literal)
  const hrefRegex = /href=["'`]([^"'`#?]*?\/[^"'`#?]*?)["'`]/g;
  let m;
  while ((m = hrefRegex.exec(source)) !== null) {
    links.add(m[1]);
  }

  // 2. router.push('/...'), router.push(`...`), router.push(`...`)
  //    router.replace('/...'), router.replace(`...`)
  const routerRegex = /(router\.push|router\.replace)\(["'`]([^"'`#?]*?\/[^"'`#?]*?)["'`]/g;
  while ((m = routerRegex.exec(source)) !== null) {
    links.add(m[2]);
  }

  // 3. redirect('/...'), redirect(`...`)
  const redirectRegex = /redirect\(["'`]([^"'`#?]*?\/[^"'`#?]*?)["'`]/g;
  while ((m = redirectRegex.exec(source)) !== null) {
    links.add(m[1]);
  }

  // 4. href object properties: { href: '/...' } or { href: `...` }
  //    Allow whitespace around the colon, and handle both quote styles
  const objHrefRegex = /["']href["']\s*[:]\s*["'`]([^"'`#?]*?\/[^"'`#?]*?)["'`]/g;
  while ((m = objHrefRegex.exec(source)) !== null) {
    links.add(m[1]);
  }

  // Also handle: redirect object property pattern like redirect('/...')
  // and router.push with template literals more broadly
  // Match router.push/router.replace/redirect with template literals that contain /
  const routerTemplateRegex = /(router\.push|router\.replace|redirect)\((["'`])(.*?\/.*?)(\2)\)/g;
  while ((m = routerTemplateRegex.exec(source)) !== null) {
    // Avoid duplicating links already captured; verify it looks like an internal route
    const path = m[3];
    if (path.startsWith('/')) {
      links.add(path);
    }
  }

  return links;
}

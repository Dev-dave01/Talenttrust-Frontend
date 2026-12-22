import { describe, it, expect, beforeEach, vi } from 'vitest';
import { routeExists, extractLinks } from '../..';

// -- routeExists tests --

describe('routeExists', () => {
  let originalExistsSync: typeof existsSync;

  beforeEach(() => {
    originalExistsSync = existsSync;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    existsSync.mockRestore();
  });

  it('resolves static root / to page.tsx', () => {
    existsSync.mockReturnValue(true);
    // @ts-expect-error - we're testing the function logic
    expect(routeExists('/', '')).toBe(true);
  });

  it('resolves /contracts static link', () => {
    existsSync.mockReturnValue(true);
    // @ts-expect-error - testing internal logic
    expect(routeExists('/contracts', '')).toBe(true);
  });

  it('resolves dynamic [id] route normalized to [] segment', () => {
    // /contracts/${id} -> /contracts/[] after normalization
    // We need a directory structure: app/contracts/[id]/page.tsx
    existsSync.mockReturnValue(true);
    // @ts-expect-error - testing internal logic
    expect(routeExists('/contracts/${id}', '')).toBe(true);
  });

  it('resolves template-literal dynamic segment', () => {
    existsSync.mockReturnValue(true);
    // /contracts/${contract.id} -> /contracts/[] after normalization
    // @ts-expect-error - testing internal logic
    expect(routeExists('/contracts/${contract.id}', '')).toBe(true);
  });

  it('fails for a known-broken link', () => {
    existsSync.mockReturnValue(false);
    // @ts-expect-error - testing internal logic
    expect(routeExists('/nonexistent-page', '')).toBe(false);
  });
});

// -- extractLinks tests --

describe('extractLinks', () => {
  it('extracts href attributes from double-quoted HTML', () => {
    const src = '<a href="/contracts">Contracts</a>';
    const links = extractLinks(src);
    expect(links).toContain('/contracts');
  });

  it('extracts href attributes from single-quoted HTML', () => {
    const src = `<a href='/reputation'>Reputation</a>`;
    const links = extractLinks(src);
    expect(links).toContain('/reputation');
  });

  it('extracts href attributes from template literals', () => {
    const src = `<a href={\`/contracts/${1}/statement\`}>Statement</a>`;
    // In JS string, the backticks and ${} are literal; the regex should still catch /contracts/
    const links = extractLinks(src);
    expect(links).toContain('/contracts/');
  });

  it('extracts router.push targets', () => {
    const src = `router.push('/contracts');`;
    const links = extractLinks(src);
    expect(links).toContain('/contracts');
  });

  it('extracts router.replace targets', () => {
    const src = `router.replace('/reputation');`;
    const links = extractLinks(src);
    expect(links).toContain('/reputation');
  });

  it('extracts redirect targets', () => {
    const src = `redirect('/docs');`;
    const links = extractLinks(src);
    expect(links).toContain('/docs');
  });

  it('extracts href object properties', () => {
    const src = `{ href: '/contracts' }`;
    const links = extractLinks(src);
    expect(links).toContain('/contracts');
  });

  it('extracts href object properties with template literals', () => {
    const src = `{ href: \`/contracts/${1}\` }`;
    const links = extractLinks(src);
    expect(links).toContain('/contracts/');
  });

  it('extracts dynamic [id] routes from source', () => {
    const src = `router.push('/contracts/${id}');`;
    const links = extractLinks(src);
    // The regex captures /contracts/${id} as-is; routeExists will normalize it.
    expect(links).toContain('/contracts/');
  });

  it('returns a Set with known-broken link that routeExists rejects', () => {
    // A link that doesn't correspond to any actual page
    const src = `router.push('/nonexistent');`;
    const links = extractLinks(src);
    expect(links).toContain('/nonexistent');
  });

  it('ignores external absolute URLs', () => {
    const src = '<a href="https://evil.example">Evil</a>';
    const links = extractLinks(src);
    // Should NOT include external URLs (no leading /)
    expect(links).not.toContain('https://evil.example');
  });

  it('ignores protocol-relative URLs', () => {
    const src = '<a href="//evil.example">Evil</a>';
    const links = extractLinks(src);
    expect(links).not.toContain('//evil.example');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sitemap', () => {
  it('returns absolute URLs for the public static routes using the default site URL', () => {
    expect(sitemap()).toEqual([
      { url: 'https://talenttrust-frontend.vercel.app/' },
      { url: 'https://talenttrust-frontend.vercel.app/contracts' },
      { url: 'https://talenttrust-frontend.vercel.app/reputation' },
      { url: 'https://talenttrust-frontend.vercel.app/docs' },
      { url: 'https://talenttrust-frontend.vercel.app/status' },
    ]);
  });

  it('respects NEXT_PUBLIC_SITE_URL', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://preview.example.test/');

    expect(sitemap()).toEqual([
      { url: 'https://preview.example.test/' },
      { url: 'https://preview.example.test/contracts' },
      { url: 'https://preview.example.test/reputation' },
      { url: 'https://preview.example.test/docs' },
      { url: 'https://preview.example.test/status' },
    ]);
  });

  it('falls back to the default site URL when NEXT_PUBLIC_SITE_URL is empty', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');

    expect(sitemap().map((entry) => entry.url)).toEqual([
      'https://talenttrust-frontend.vercel.app/',
      'https://talenttrust-frontend.vercel.app/contracts',
      'https://talenttrust-frontend.vercel.app/reputation',
      'https://talenttrust-frontend.vercel.app/docs',
      'https://talenttrust-frontend.vercel.app/status',
    ]);
  });
});

describe('robots', () => {
  it('allows public routes, disallows /offline and /contracts/onchain/, and references the sitemap', () => {
    expect(robots()).toEqual({
      rules: {
        userAgent: '*',
        allow: ['/', '/contracts', '/reputation', '/docs', '/status'],
        disallow: ['/offline', '/contracts/onchain/'],
      },
      sitemap: 'https://talenttrust-frontend.vercel.app/sitemap.xml',
    });
  });

  it('respects NEXT_PUBLIC_SITE_URL for the sitemap URL', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://preview.example.test');

    expect(robots().sitemap).toBe('https://preview.example.test/sitemap.xml');
  });
});

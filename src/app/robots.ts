import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/metadata';
import { PUBLIC_STATIC_ROUTES } from './sitemap';

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: {
      userAgent: '*',
      allow: [...PUBLIC_STATIC_ROUTES],
      disallow: ['/offline', '/contracts/onchain/'],
    },
    sitemap: new URL('/sitemap.xml', siteUrl).toString(),
  };
}

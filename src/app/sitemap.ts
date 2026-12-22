import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/metadata';

export const PUBLIC_STATIC_ROUTES = [
  '/',
  '/contracts',
  '/reputation',
  '/docs',
  '/status',
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();

  return PUBLIC_STATIC_ROUTES.map((route) => ({
    url: new URL(route, siteUrl).toString(),
  }));
}

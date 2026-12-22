import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateMetadata } from '../escrowMetadata';

const params = Promise.resolve({ id: '42' });

describe('escrow route metadata', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('uses the title and current status for previews', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      data: { id: 42, title: 'Logo design', status: 'Funded' },
    }) }));
    expect(await generateMetadata({ params })).toMatchObject({
      title: 'Escrow #42: Logo design',
      openGraph: { description: expect.stringContaining('Funded') },
    });
  });

  it.each([404, 503])('keeps the ID for HTTP %i', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status, ok: false }));
    expect((await generateMetadata({ params })).title).toBe('Escrow #42');
  });

  it('handles an unreachable API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await generateMetadata({ params })).title).toBe('Escrow #42');
  });
});

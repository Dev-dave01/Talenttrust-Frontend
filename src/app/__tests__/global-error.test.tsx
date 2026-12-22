import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import GlobalError from '../global-error';

vi.mock('@/lib/errorReporter', () => ({
  reportError: vi.fn(),
}));

describe('GlobalError', () => {
  const error = Object.assign(new Error('Boom'), { digest: 'abc123' });
  const reset = vi.fn();

  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies data-theme="dark" from stored tt.theme', async () => {
    window.localStorage.setItem('tt.theme', 'dark');

    render(<GlobalError error={error} reset={reset} />);

    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    });
  });

  it('applies data-theme="light" from stored tt.theme', async () => {
    window.localStorage.setItem('tt.theme', 'light');

    render(<GlobalError error={error} reset={reset} />);

    await waitFor(() => {
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    });
  });

  it('omits data-theme when tt.theme is unset or unrecognized', () => {
    window.localStorage.setItem('tt.theme', 'system');

    render(<GlobalError error={error} reset={reset} />);

    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
  });

  it('never throws when localStorage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Access is denied', 'SecurityError');
    });

    expect(() => render(<GlobalError error={error} reset={reset} />)).not.toThrow();

    expect(screen.getByRole('heading', { name: /something went wrong/i })).toBeInTheDocument();
    expect(document.documentElement.getAttribute('data-theme')).toBeNull();
  });

  it('includes CSS custom properties with prefers-color-scheme: dark and data-theme selectors', () => {
    const { container } = render(<GlobalError error={error} reset={reset} />);

    const styleEl = document.head.querySelector('style') ?? container.querySelector('style');
    expect(styleEl).not.toBeNull();
    const css = styleEl?.textContent ?? '';
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain('[data-theme="light"]');
    expect(css).toContain('--ge-bg');
    expect(css).toContain('--ge-text');
  });
});

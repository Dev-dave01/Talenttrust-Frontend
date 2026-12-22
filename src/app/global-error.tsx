'use client';

import { useEffect, useRef, useState } from 'react';
import { reportError } from '@/lib/errorReporter';

const THEME_STORAGE_KEY = 'tt.theme';

const globalErrorStyles = `
  :root, :root[data-theme="light"] {
    --ge-bg: #f7f8fc;
    --ge-surface: #ffffff;
    --ge-surface-2: #f1f3fa;
    --ge-text: #0f172a;
    --ge-muted: #5b6478;
    --ge-border: #e3e7f0;
    --ge-brand: #4f46e5;
    --ge-brand-ink: #ffffff;
    color-scheme: light;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --ge-bg: #0b1020;
      --ge-surface: #121a2e;
      --ge-surface-2: #18223a;
      --ge-text: #e6e9f2;
      --ge-muted: #98a2b8;
      --ge-border: #243049;
      --ge-brand: #818cf8;
      --ge-brand-ink: #0b1020;
      color-scheme: dark;
    }
  }
  :root[data-theme="dark"] {
    --ge-bg: #0b1020;
    --ge-surface: #121a2e;
    --ge-surface-2: #18223a;
    --ge-text: #e6e9f2;
    --ge-muted: #98a2b8;
    --ge-border: #243049;
    --ge-brand: #818cf8;
    --ge-brand-ink: #0b1020;
    color-scheme: dark;
  }
`;

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const reported = useRef(false);
  const [theme, setTheme] = useState<'light' | 'dark' | undefined>(undefined);
  const isDev = process.env.NODE_ENV === 'development';

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        setTheme(stored);
        document.documentElement.setAttribute('data-theme', stored);
      }
    } catch {
      // Ignore storage access errors (e.g. blocked storage / private mode)
    }
  }, []);

  useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    reportError(error, { boundary: 'global-error', digest: error.digest });
  }, [error]);

  return (
    <html lang="en" data-theme={theme}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: globalErrorStyles }} />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: '32px 20px',
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
          background: 'var(--ge-bg)',
          color: 'var(--ge-text)',
        }}
      >
        <main style={{ maxWidth: 560, textAlign: 'center' }}>
          <p
            style={{
              display: 'inline-block',
              padding: '5px 12px',
              borderRadius: 999,
              border: '1px solid var(--ge-border)',
              color: 'var(--ge-muted)',
              fontSize: '0.85rem',
              fontWeight: 500,
              margin: 0,
            }}
          >
            Error
          </p>
          <h1
            ref={heading}
            tabIndex={-1}
            style={{ fontSize: '2.2rem', lineHeight: 1.2, letterSpacing: '-0.02em', margin: '16px 0 8px' }}
          >
            Something went wrong
          </h1>
          <p style={{ color: 'var(--ge-muted)', marginBottom: 28 }}>
            The app hit an unexpected problem. Reloading usually fixes it.
          </p>
          {isDev && (error.message || error.digest) && (
            <pre
              style={{
                textAlign: 'left',
                maxWidth: 480,
                margin: '0 auto 28px',
                padding: '14px 16px',
                borderRadius: 10,
                background: 'var(--ge-surface-2)',
                border: '1px solid var(--ge-border)',
                fontSize: '0.85rem',
                whiteSpace: 'pre-wrap',
                overflowX: 'auto',
              }}
            >
              {error.digest ? `Digest: ${error.digest}\n` : ''}
              {error.message}
            </pre>
          )}
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: '11px 18px',
                borderRadius: 10,
                border: '1px solid transparent',
                background: 'var(--ge-brand)',
                color: 'var(--ge-brand-ink)',
                fontWeight: 600,
                fontSize: '0.95rem',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              Try again
            </button>
            <a
              href="/"
              style={{
                padding: '11px 18px',
                borderRadius: 10,
                border: '1px solid var(--ge-border)',
                background: 'var(--ge-surface)',
                color: 'var(--ge-text)',
                fontWeight: 600,
                fontSize: '0.95rem',
                textDecoration: 'none',
              }}
            >
              Go home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}

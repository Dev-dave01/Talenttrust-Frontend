import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { GlobalErrorHandlers } from '../GlobalErrorHandlers';
import { reportError } from '@/lib/errorReporter';

describe('GlobalErrorHandlers', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports window error with event.error, falling back to event.message, with source and filename', () => {
    render(<GlobalErrorHandlers />);

    // Simulate a window error event with error property
    const error = new Error('test window error');
    const errorEvent = new ErrorEvent('error', { error, filename: 'test.js' });
    window.dispatchEvent(errorEvent);

    // Check that reportError was called with correct args
    expect(reportError).toHaveBeenCalledTimes(1);
    const [reportedError, context] = reportError.mock.calls[0];
    expect(reportedError).toBe(error);
    expect(context).toEqual(expect.objectContaining({ source: 'window-error', filename: 'test.js' }));
  });

  it('reports window error falling back to event.message when error is null', () => {
    render(<GlobalErrorHandlers />);

    // Simulate a window error event without error property (e.g., string error)
    const errorEvent = new ErrorEvent('error', { message: 'string error message', filename: 'test.js' });
    window.dispatchEvent(errorEvent);

    expect(reportError).toHaveBeenCalledTimes(1);
    const [reportedError, context] = reportError.mock.calls[0];
    expect(reportedError).toBe('string error message');
    expect(context).toEqual(expect.objectContaining({ source: 'window-error', filename: 'test.js' }));
  });

  it('reports unhandled rejection with reason and source', () => {
    render(<GlobalErrorHandlers />);

    const reason = new Error('test rejection reason');
    // @ts-expect-error - jsdom PromiseRejectionEvent requires a promise
    const rejectionEvent = new PromiseRejectionEvent('unhandledrejection', { reason });
    window.dispatchEvent(rejectionEvent);

    expect(reportError).toHaveBeenCalledTimes(1);
    const [reportedError, context] = reportError.mock.calls[0];
    expect(reportedError).toBe(reason);
    expect(context).toEqual(expect.objectContaining({ source: 'unhandled-rejection' }));
  });

  it('does not report after unmount', () => {
    const { unmount } = render(<GlobalErrorHandlers />);

    const error = new Error('test error before unmount');
    window.dispatchEvent(new ErrorEvent('error', { error }));

    expect(reportError).toHaveBeenCalledTimes(1);

    unmount();

    // After unmount, the listeners are removed
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('test error after unmount') }));

    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('dispatches unhandledrejection with reason', () => {
    render(<GlobalErrorHandlers />);

    const reason = 'string rejection reason';
    // @ts-expect-error - jsdom PromiseRejectionEvent requires a promise
    const rejectionEvent = new PromiseRejectionEvent('unhandledrejection', { reason });
    window.dispatchEvent(rejectionEvent);

    expect(reportError).toHaveBeenCalledTimes(1);
    const [reportedError, context] = reportError.mock.calls[0];
    expect(reportedError).toBe(reason);
    expect(context).toEqual(expect.objectContaining({ source: 'unhandled-rejection' }));
  });
});

/** Upload watchdog (M9): a parse that never finishes is stopped with a clear error. */
import { describe, expect, it, vi } from 'vitest';
import { EngineTimeoutError, parseTimeoutMs, withWatchdog } from './engineClient';

describe('upload watchdog', () => {
  it('scales the parse budget with the upload size', () => {
    expect(parseTimeoutMs(0)).toBe(60_000);
    expect(parseTimeoutMs(25_000_000)).toBe(60_000 + 3 * 15_000);
  });

  it('stops a hung call, runs the cleanup and rejects with a clear message', async () => {
    vi.useFakeTimers();
    try {
      const kill = vi.fn();
      const hung = withWatchdog(new Promise<never>(() => undefined), 1000, kill, 'Reading the upload');
      const caught = hung.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1001);
      const err = await caught;
      expect(kill).toHaveBeenCalledOnce();
      expect(err).toBeInstanceOf(EngineTimeoutError);
      expect((err as Error).message).toMatch(/did not finish within 1 s and was stopped/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes results and errors through when the call settles in time', async () => {
    const kill = vi.fn();
    await expect(withWatchdog(Promise.resolve(42), 1000, kill, 'x')).resolves.toBe(42);
    await expect(withWatchdog(Promise.reject(new Error('bad file')), 1000, kill, 'x')).rejects.toThrow('bad file');
    await expect(withWatchdog(Promise.reject('plain'), 1000, kill, 'x')).rejects.toThrow('plain');
    expect(kill).not.toHaveBeenCalled();
  });
});

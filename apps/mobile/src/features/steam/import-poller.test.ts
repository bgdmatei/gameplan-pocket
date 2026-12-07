import type { Import } from '@gameplan/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SteamResult } from '@/data/steam-api';
import { IDLE_POLL_MS, RUNNING_POLL_MS, pollImports } from './import-poller';

const running: Import = {
  id: '6f1c2a5e-8b1d-4c7a-9e2f-0a1b2c3d4e5f',
  state: 'running',
  reason: null,
  total: 10,
  done: 3,
  matched: 3,
  unmatched: 0,
  startedAt: '2026-12-07T10:00:00.000Z',
  finishedAt: null,
};

describe('pollImports', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = (answer: () => SteamResult<Import | null>) => {
    let calls = 0;
    const seen: (Import | null)[] = [];
    const stop = pollImports({
      latest: async () => {
        calls += 1;
        return answer();
      },
      onImport: (latest) => seen.push(latest),
    });
    return { stop, seen, calls: () => calls };
  };

  it('asks often while an import runs, and stops once it is over', async () => {
    let current: Import = running;
    const poller = start(() => ({ kind: 'ok', value: current }));
    await vi.advanceTimersByTimeAsync(RUNNING_POLL_MS);
    expect(poller.calls()).toBe(2);
    current = { ...running, state: 'done', done: 10 };
    await vi.advanceTimersByTimeAsync(RUNNING_POLL_MS);
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS * 4);
    expect(poller.calls()).toBe(3);
    poller.stop();
  });

  it('retries slowly when the server cannot be reached', async () => {
    const poller = start(() => ({ kind: 'offline' }));
    await vi.advanceTimersByTimeAsync(RUNNING_POLL_MS);
    expect(poller.calls()).toBe(1);
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS);
    expect(poller.calls()).toBe(2);
    poller.stop();
  });

  it('stops asking, and reports nothing more, once the group leaves the screen', async () => {
    let release: (value: SteamResult<Import | null>) => void = () => undefined;
    let calls = 0;
    const seen: (Import | null)[] = [];
    const stop = pollImports({
      latest: () => {
        calls += 1;
        return new Promise((resolve) => {
          release = resolve;
        });
      },
      onImport: (latest) => seen.push(latest),
    });
    stop();
    release({ kind: 'ok', value: running });
    await vi.advanceTimersByTimeAsync(IDLE_POLL_MS * 2);
    expect({ calls, seen }).toEqual({ calls: 1, seen: [] });
  });
});

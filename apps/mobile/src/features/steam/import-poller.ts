import type { Import } from '@gameplan/contracts';
import type { SteamResult } from '@/data/steam-api';

export const RUNNING_POLL_MS = 3_000;
export const IDLE_POLL_MS = 30_000;

export const isRunning = (latest: Import | null): boolean =>
  latest !== null && (latest.state === 'queued' || latest.state === 'running');

type Deps = {
  latest: () => Promise<SteamResult<Import | null>>;
  onImport: (latest: Import | null) => void;
};

export const pollImports = ({ latest, onImport }: Deps): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tick = async (): Promise<void> => {
    const answer = await latest().catch((): SteamResult<Import | null> => ({ kind: 'failed' }));
    if (stopped) return;
    if (answer.kind === 'ok') onImport(answer.value);
    if (answer.kind === 'ok' && !isRunning(answer.value)) return;
    timer = setTimeout(() => void tick(), answer.kind === 'ok' ? RUNNING_POLL_MS : IDLE_POLL_MS);
  };

  void tick();

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};

import { PLAYTIME_MAX_MINUTES, createEntry } from '@gameplan/domain';
import type { LibraryEntry } from '@gameplan/domain';
import { formatHlc, receive, tick } from '../clock/hlc';
import { entryId } from '../ids';
import { fieldClocks } from '../merge/merge';
import type { RowState } from '../merge/merge';
import { IMPORT_NODE_ID } from './node';

export type SteamPlaytime = { playtimeMinutes: number; playedRecently: boolean };

export type OwnedGame = SteamPlaytime & { gameId: number };

export type ImportContext = { nowMs: number; lastClock: string | null };

export type ImportWrite = { fields: Partial<LibraryEntry>; hlc: string };

export type ImportChange = { writes: ImportWrite[]; steamMinutes: number };

export const IMPORT_CREATE_CLOCK = formatHlc({ wallMs: 0, counter: 0, nodeId: IMPORT_NODE_ID });

const minutes = (value: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(0, Math.floor(value)), PLAYTIME_MAX_MINUTES) : 0;

const created = (owned: OwnedGame, steamMinutes: number, nowMs: number): Partial<LibraryEntry> => {
  const createdAt = new Date(nowMs).toISOString();
  const fields: Partial<LibraryEntry> = createEntry(
    {
      id: entryId(owned.gameId),
      gameId: owned.gameId,
      status: owned.playedRecently ? 'playing' : 'backlog',
      playtimeMinutes: steamMinutes,
      createdAt,
    },
    { today: createdAt.slice(0, 10) },
  );
  delete fields.id;
  return { ...fields, ownedOnSteam: true };
};

const latestClock = (row: RowState): string | null =>
  Object.values(fieldClocks(row.clocks)).reduce<string | null>(
    (latest, clock) => (latest === null || clock > latest ? clock : latest),
    null,
  );

const playtimeWrite = (
  current: RowState,
  added: number,
  { nowMs, lastClock }: ImportContext,
): ImportWrite | null => {
  const playtime = Number(current.fields['playtimeMinutes']);
  if (added === 0 || !Number.isInteger(playtime) || playtime >= PLAYTIME_MAX_MINUTES) return null;
  const latest = latestClock(current);
  return {
    fields: { playtimeMinutes: Math.min(playtime + added, PLAYTIME_MAX_MINUTES) },
    hlc:
      latest === null
        ? tick(lastClock, nowMs, IMPORT_NODE_ID)
        : receive(lastClock, latest, nowMs, IMPORT_NODE_ID),
  };
};

export const importChange = (
  owned: OwnedGame,
  current: RowState,
  lastSteamMinutes: number | null,
  ctx: ImportContext,
): ImportChange => {
  const steamMinutes = minutes(owned.playtimeMinutes);
  const missing = Object.fromEntries(
    Object.entries(created(owned, steamMinutes, ctx.nowMs)).filter(
      ([field]) => !(field in current.fields),
    ),
  ) as Partial<LibraryEntry>;
  const writes: ImportWrite[] = [];
  if (Object.keys(missing).length > 0) writes.push({ fields: missing, hlc: IMPORT_CREATE_CLOCK });
  if ('playtimeMinutes' in current.fields) {
    const added = Math.max(0, steamMinutes - (lastSteamMinutes ?? 0));
    const write = playtimeWrite(current, added, ctx);
    if (write !== null) writes.push(write);
  }
  return { writes, steamMinutes };
};

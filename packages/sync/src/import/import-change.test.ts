import { PLAYTIME_MAX_MINUTES, createEntry } from '@gameplan/domain';
import { describe, expect, it } from 'vitest';
import { formatHlc, parseHlc } from '../clock/hlc';
import { entryId } from '../ids';
import { EMPTY_ROW } from '../merge/merge';
import type { RowState } from '../merge/merge';
import { IMPORT_CREATE_CLOCK, importChange } from './import-change';
import { IMPORT_NODE_ID } from './node';

const NOW = Date.UTC(2026, 11, 7, 12);
const GAME = 1942;
const DEVICE_CLOCK = formatHlc({ wallMs: NOW + 30_000, counter: 4, nodeId: '3f9a2c1b7d4e8f60' });

const rowOf = (fields: Record<string, unknown>): RowState => ({
  fields,
  clocks: Object.fromEntries(Object.keys(fields).map((field) => [field, DEVICE_CLOCK])),
});

const deviceRow = (extra: Record<string, unknown> = {}): RowState => {
  const fields: Record<string, unknown> = createEntry(
    {
      id: entryId(GAME),
      gameId: GAME,
      status: 'completed',
      playtimeMinutes: 30,
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    { today: '2026-12-01' },
  );
  delete fields['id'];
  return rowOf({ ...fields, ...extra });
};

const owned = (playtimeMinutes: number, playedRecently = false) => ({
  gameId: GAME,
  playtimeMinutes,
  playedRecently,
});
const ctx = { nowMs: NOW, lastClock: null };

const afterDevice = expect.toSatisfy(
  (hlc: string) => hlc > DEVICE_CLOCK && parseHlc(hlc).nodeId === IMPORT_NODE_ID,
);

describe('importChange', () => {
  it.each([
    { label: 'a game played lately', recent: true, status: 'playing', startedOn: '2026-12-07' },
    { label: 'a game not played lately', recent: false, status: 'backlog', startedOn: null },
  ])('creates every field of $label, at the earliest clock', ({ recent, status, startedOn }) => {
    const change = importChange(owned(90, recent), EMPTY_ROW, null, ctx);
    expect(change).toEqual({
      writes: [
        {
          fields: expect.objectContaining({
            gameId: GAME,
            status,
            startedOn,
            playtimeMinutes: 90,
            ownedOnSteam: true,
            archived: false,
            createdAt: '2026-12-07T12:00:00.000Z',
          }),
          hlc: IMPORT_CREATE_CLOCK,
        },
      ],
      steamMinutes: 90,
    });
    expect(Object.keys(change.writes[0]?.fields ?? {})).not.toContain('id');
  });

  // Review finding: a row missing fields once went down the create path whole,
  // whose earliest clock lost to the device's playtime, and Steam's minutes
  // were recorded as counted without ever being added.
  it('fills only what a partial row lacks, and still adds Steam’s playtime to it', () => {
    const change = importChange(
      owned(90),
      rowOf({ status: 'dropped', playtimeMinutes: 30 }),
      null,
      ctx,
    );
    expect(change.writes).toEqual([
      {
        fields: expect.not.objectContaining({ status: expect.anything() }),
        hlc: IMPORT_CREATE_CLOCK,
      },
      { fields: { playtimeMinutes: 120 }, hlc: afterDevice },
    ]);
    expect(change.writes[0]?.fields).toMatchObject({ gameId: GAME, ownedOnSteam: true });
    expect(change.writes[0]?.fields).not.toHaveProperty('playtimeMinutes');
  });

  it.each([
    {
      label: 'the first import adds all of Steam’s playtime and marks it owned',
      row: deviceRow(),
      last: null,
      steam: 100,
      writes: [
        { fields: { ownedOnSteam: true }, hlc: IMPORT_CREATE_CLOCK },
        { fields: { playtimeMinutes: 130 }, hlc: afterDevice },
      ],
    },
    {
      label: 'a later import adds only the increase',
      row: deviceRow({ ownedOnSteam: true }),
      last: 100,
      steam: 160,
      writes: [{ fields: { playtimeMinutes: 90 }, hlc: afterDevice }],
    },
    {
      label: 'a lower Steam figure adds nothing',
      row: deviceRow({ ownedOnSteam: true }),
      last: 100,
      steam: 80,
      writes: [],
    },
    {
      label: 'playtime stops at the ceiling',
      row: deviceRow({ ownedOnSteam: true, playtimeMinutes: PLAYTIME_MAX_MINUTES - 10 }),
      last: 0,
      steam: 50,
      writes: [{ fields: { playtimeMinutes: PLAYTIME_MAX_MINUTES }, hlc: afterDevice }],
    },
    {
      label: 'a malformed Steam figure counts as none',
      row: deviceRow({ ownedOnSteam: true }),
      last: 0,
      steam: -12.5,
      writes: [],
    },
  ])('on an existing entry, $label', ({ row, last, steam, writes }) => {
    const change = importChange(owned(steam, true), row, last, ctx);
    expect(change.writes).toEqual(writes);
    expect(change.steamMinutes).toBe(Math.max(0, Math.floor(steam)));
  });
});

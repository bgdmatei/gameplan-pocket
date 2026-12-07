import { ENTRY_STATUSES, PLAYTIME_MAX_MINUTES, createEntry } from '@gameplan/domain';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { receive, tick } from '../clock/hlc';
import { entryId } from '../ids';
import { EMPTY_ROW, fieldClocks, mergeOp } from '../merge/merge';
import type { RowState } from '../merge/merge';
import { OP_SCHEMA_VERSION } from '../op/schema';
import type { Op } from '../op/schema';
import { importChange } from './import-change';

const replay = {
  numRuns: Number(process.env.FC_NUM_RUNS ?? 500),
  ...(process.env.FC_SEED === undefined ? {} : { seed: Number(process.env.FC_SEED) }),
  ...(process.env.FC_PATH === undefined ? {} : { path: process.env.FC_PATH }),
};

const GAME = 1942;
const ID = entryId(GAME);
const START = Date.UTC(2026, 11, 7);
const DEVICES = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb'] as const;

const opOf = (fields: Record<string, unknown>, hlc: string, n: number): Op =>
  ({
    id: `op-${n}`,
    entity: 'library_entry',
    entityId: ID,
    type: 'set',
    fields,
    hlc,
    schemaVersion: OP_SCHEMA_VERSION,
  }) as Op;

const fullEntry = (status: (typeof ENTRY_STATUSES)[number], playtimeMinutes: number) => {
  const fields: Record<string, unknown> = createEntry(
    { id: ID, gameId: GAME, status, playtimeMinutes, createdAt: '2026-12-01T10:00:00.000Z' },
    { today: '2026-12-01' },
  );
  delete fields['id'];
  return fields;
};

const changeArb = fc.oneof(
  fc.record({ status: fc.constantFrom(...ENTRY_STATUSES) }),
  fc.record({ rating: fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }) }),
  fc.record({ favourite: fc.boolean() }),
  fc.record({ playtimeMinutes: fc.integer({ min: 0, max: 5_000 }) }),
);

const deviceStepArb = fc.record({
  kind: fc.constant('device' as const),
  device: fc.constantFrom(0, 1),
  create: fc.boolean(),
  status: fc.constantFrom(...ENTRY_STATUSES),
  playtime: fc.integer({ min: 0, max: 5_000 }),
  change: changeArb,
  skewMs: fc.integer({ min: -60_000, max: 60_000 }),
  delay: fc.nat({ max: 6 }),
});

const importStepArb = fc.record({
  kind: fc.constant('import' as const),
  steam: fc.integer({ min: 0, max: 20_000 }),
  recent: fc.boolean(),
});

const stepsArb = fc.array(
  fc.tuple(fc.oneof(deviceStepArb, importStepArb), fc.integer({ min: 1, max: 120_000 })),
  { minLength: 1, maxLength: 30 },
);

type Server = { row: RowState; last: number | null; clock: string | null };

const runImport = (server: Server, steam: number, recent: boolean, nowMs: number, n: number) => {
  const change = importChange(
    { gameId: GAME, playtimeMinutes: steam, playedRecently: recent },
    server.row,
    server.last,
    { nowMs, lastClock: server.clock },
  );
  server.last = change.steamMinutes;
  for (const write of change.writes) {
    server.row = mergeOp(server.row, opOf(write.fields, write.hlc, n));
    if (write.hlc > (server.clock ?? '')) server.clock = write.hlc;
  }
};

const latest = (row: RowState): string | null =>
  Object.values(fieldClocks(row.clocks)).reduce<string | null>(
    (max, clock) => (max === null || clock > max ? clock : max),
    null,
  );

describe('Steam import', () => {
  it('never changes a field a device wrote, other than playtime, whatever order ops arrive in', () => {
    fc.assert(
      fc.property(stepsArb, (steps) => {
        const server: Server = { row: EMPTY_ROW, last: null, clock: null };
        const deviceClocks: (string | null)[] = [null, null];
        const deviceOps: Op[] = [];
        const pending: { op: Op; at: number }[] = [];
        let now = START;
        let imported = false;

        steps.forEach(([step, advance], index) => {
          now += advance;
          if (step.kind === 'import') {
            runImport(server, step.steam, step.recent, now, index);
            imported = true;
          } else {
            const node = DEVICES[step.device];
            const hlc = tick(deviceClocks[step.device] ?? null, now + step.skewMs, node);
            deviceClocks[step.device] = hlc;
            const fields: Record<string, unknown> = step.create
              ? fullEntry(step.status, step.playtime)
              : step.change;
            const op = opOf(fields, hlc, index);
            deviceOps.push(op);
            pending.push({ op, at: index + step.delay });
          }
          for (const { op } of pending.filter(({ at }) => at <= index)) {
            server.row = mergeOp(server.row, op);
          }
          pending.splice(0, pending.length, ...pending.filter(({ at }) => at > index));
        });
        for (const { op } of pending) server.row = mergeOp(server.row, op);

        const devicesAlone = deviceOps.reduce(mergeOp, EMPTY_ROW);
        for (const [field, value] of Object.entries(devicesAlone.fields)) {
          if (field === 'playtimeMinutes') continue;
          expect(server.row.fields[field]).toEqual(value);
        }
        if (imported) expect(server.row.fields['ownedOnSteam']).toBe(true);
      }),
      replay,
    );
  });

  it('keeps playtime at the last device value plus Steam’s increases since, none twice', () => {
    fc.assert(
      fc.property(stepsArb, (steps) => {
        const server: Server = { row: EMPTY_ROW, last: null, clock: null };
        const deviceClocks: (string | null)[] = [null, null];
        let expected: number | null = null;
        let steamSeen: number | null = null;
        let now = START;

        steps.forEach(([step, advance], index) => {
          now += advance;
          if (step.kind === 'import') {
            const added = Math.max(0, step.steam - (steamSeen ?? 0));
            steamSeen = step.steam;
            expected =
              expected === null ? step.steam : Math.min(expected + added, PLAYTIME_MAX_MINUTES);
            runImport(server, step.steam, step.recent, now, index);
          } else {
            if (expected === null && !step.create) return;
            const node = DEVICES[step.device];
            const seen = latest(server.row);
            const last = deviceClocks[step.device] ?? null;
            const hlc =
              seen === null
                ? tick(last, now + step.skewMs, node)
                : receive(last, seen, now + step.skewMs, node);
            deviceClocks[step.device] = hlc;
            const fields: Record<string, unknown> = step.create
              ? fullEntry(step.status, step.playtime)
              : step.change;
            server.row = mergeOp(server.row, opOf(fields, hlc, index));
            if (typeof fields['playtimeMinutes'] === 'number') expected = fields['playtimeMinutes'];
          }
          expect(server.row.fields['playtimeMinutes'] ?? null).toBe(expected);
        });
      }),
      replay,
    );
  });
});

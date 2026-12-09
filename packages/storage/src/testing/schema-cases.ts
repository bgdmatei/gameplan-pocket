import { migrate } from '@gameplan/db-schema';
import { createEntry } from '@gameplan/domain';
import {
  hasSteamGames,
  isUnsortedImport,
  listLibraryGrid,
  listNowPlaying,
} from '../repositories/library-entries';
import { listOpenConflicts } from '../repositories/note-conflicts';
import { SYNCED_ROWS, readSyncedRow } from '../repositories/synced-rows';
import { writeRows } from '../repositories/write';
import { assertEqual } from './assert';
import type { AdapterCase } from './cases';
import { statsCases } from './stats-cases';

/**
 * Cases on the app's own schema, not the adapter contract: what a migration
 * or a query does only counts once it runs on op-sqlite, so the device check
 * runs these after the contract.
 */
export const schemaCases: readonly AdapterCase[] = [
  {
    name: 'stores a note conflict and reads it back through its note',
    run: async (adapter) => {
      await migrate(adapter);
      const createdAt = '2026-11-24T10:00:00.000Z';
      const conflict = {
        id: 'conflict-1',
        noteItemId: 'note-1',
        text: 'Lever behind the waterfall, «left» one',
        fromNodeId: '00000000000000aa',
        hlc: '000000000000001:00000:00000000000000aa',
        createdAt,
        resolved: false,
      };
      await adapter.transaction((tx) =>
        writeRows(tx, {
          rows: [
            {
              table: SYNCED_ROWS.library_entries.table,
              row: SYNCED_ROWS.library_entries.toRow(
                createEntry(
                  { id: 'entry-1', gameId: 1942, status: 'playing', createdAt },
                  { today: '2026-11-24' },
                ),
                { fieldHlc: '{}', deleted: false, now: createdAt },
              ),
            },
            {
              table: 'note_items',
              row: {
                id: 'note-1',
                entry_id: 'entry-1',
                type: 'puzzle',
                text: 'Lever',
                location: null,
                resolved: false,
                created_at: createdAt,
                updated_at: createdAt,
              },
            },
            {
              table: SYNCED_ROWS.note_conflicts.table,
              row: SYNCED_ROWS.note_conflicts.toRow(conflict, {
                fieldHlc: '{}',
                deleted: false,
                now: createdAt,
              }),
            },
          ],
        }),
      );

      assertEqual(await listOpenConflicts(adapter, 'note-1'), [conflict], 'open conflicts');
    },
  },
  {
    name: 'keeps an entry owned on Steam, and reads one never imported as not owned',
    run: async (adapter) => {
      await migrate(adapter);
      const createdAt = '2026-12-07T10:00:00.000Z';
      const entry = (id: string, gameId: number) =>
        createEntry({ id, gameId, status: 'backlog', createdAt }, { today: '2026-12-07' });
      const codec = SYNCED_ROWS.library_entries;
      const meta = { fieldHlc: '{}', deleted: false, now: createdAt };
      await adapter.transaction((tx) =>
        writeRows(tx, {
          rows: [
            {
              table: codec.table,
              row: codec.toRow({ ...entry('steam', 1942), ownedOnSteam: true }, meta),
            },
            { table: codec.table, row: codec.toRow(entry('manual', 1020), meta) },
          ],
        }),
      );

      const owned = await adapter.transaction(async (tx) => [
        (await readSyncedRow(tx, codec, 'steam'))?.value.ownedOnSteam,
        (await readSyncedRow(tx, codec, 'manual'))?.value.ownedOnSteam,
      ]);
      assertEqual(owned, [true, undefined], 'owned on Steam');
    },
  },
  {
    name: 'lists every Steam game under Steam, and in a status only once a device set it',
    run: async (adapter) => {
      await migrate(adapter);
      const createdAt = '2026-12-07T10:00:00.000Z';
      const importNode = '0000000000000001';
      const byImport = JSON.stringify({ status: `000000000000000:0000:${importNode}` });
      const byDevice = JSON.stringify({ status: '001765100000000:0000:a1b2c3d4e5f60718' });
      const codec = SYNCED_ROWS.library_entries;
      const games = [
        [1, 'Imported, unsorted', 'backlog', true, byImport],
        [2, 'Imported, playing', 'playing', true, byImport],
        [3, 'Imported, sorted', 'backlog', true, byDevice],
        [4, 'Added by hand', 'backlog', true, '{}'],
        [5, 'Not on Steam', 'backlog', false, '{}'],
      ] as const;
      for (const [id, name] of games) {
        await adapter.execute(
          'INSERT INTO games (id, name, slug, fetched_at) VALUES (?, ?, ?, ?)',
          [id, name, `game-${String(id)}`, createdAt],
        );
      }
      assertEqual(await hasSteamGames(adapter), false, 'before the import');
      await adapter.transaction((tx) =>
        writeRows(tx, {
          rows: games.map(([id, , status, owned, fieldHlc]) => ({
            table: codec.table,
            row: codec.toRow(
              {
                ...createEntry(
                  { id: `entry-${String(id)}`, gameId: id, status, createdAt },
                  { today: '2026-12-07' },
                ),
                ...(owned && { ownedOnSteam: true }),
              },
              { fieldHlc, deleted: false, now: createdAt },
            ),
          })),
        }),
      );

      const names = async (options: { status?: 'backlog'; ownedOnSteam?: boolean }) =>
        (
          await listLibraryGrid(adapter, {
            ...options,
            ...(options.ownedOnSteam === undefined && { hideUnsortedFrom: importNode }),
            sort: 'name',
          })
        ).rows.map((row) => row.name);
      assertEqual(
        await names({ ownedOnSteam: true }),
        ['Added by hand', 'Imported, playing', 'Imported, sorted', 'Imported, unsorted'],
        'Steam',
      );
      assertEqual(
        await names({ status: 'backlog' }),
        ['Added by hand', 'Imported, sorted', 'Not on Steam'],
        'Backlog',
      );
      assertEqual(
        (await listNowPlaying(adapter, importNode)).map((game) => game.name),
        [],
        'Now Playing',
      );
      assertEqual(await hasSteamGames(adapter), true, 'after the import');
      assertEqual(
        [
          await isUnsortedImport(adapter, 'entry-1', importNode),
          await isUnsortedImport(adapter, 'entry-3', importNode),
        ],
        [true, false],
        'unsorted, by entry',
      );
    },
  },
  {
    name: 'dates a Now Playing game from its move to Playing, not its last edit',
    run: async (adapter) => {
      await migrate(adapter);
      const node = 'a1b2c3d4e5f60718';
      const clock = (wallMs: string) => `${wallMs}:00000:${node}`;
      const codec = SYNCED_ROWS.library_entries;
      const games = [
        [1, 'Alpha', '001796119200000', '2026-12-08T10:00:00.000Z'],
        [2, 'Beta', '001796464800000', '2026-12-05T10:00:00.000Z'],
      ] as const;
      for (const [id, name] of games) {
        await adapter.execute(
          'INSERT INTO games (id, name, slug, fetched_at) VALUES (?, ?, ?, ?)',
          [id, name, `game-${String(id)}`, '2026-12-01T10:00:00.000Z'],
        );
      }
      await adapter.transaction((tx) =>
        writeRows(tx, {
          rows: games.map(([id, , movedToPlaying, lastEdit]) => ({
            table: codec.table,
            row: codec.toRow(
              createEntry(
                {
                  id: `entry-${String(id)}`,
                  gameId: id,
                  status: 'playing',
                  createdAt: '2026-12-01T10:00:00.000Z',
                },
                { today: '2026-12-01' },
              ),
              {
                fieldHlc: JSON.stringify({
                  progress: clock('001796724000000'),
                  status: clock(movedToPlaying),
                }),
                deleted: false,
                now: lastEdit,
              },
            ),
          })),
        }),
      );

      assertEqual(
        (await listNowPlaying(adapter, '0000000000000001')).map((game) => [
          game.name,
          game.playingSince,
        ]),
        [
          ['Beta', '2026-12-05T10:00:00.000Z'],
          ['Alpha', '2026-12-01T10:00:00.000Z'],
        ],
        'Now Playing',
      );
    },
  },
  ...statsCases,
];

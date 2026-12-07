import { createIgdbFromEnv } from '../catalog/igdb/create';
import { loadDotEnv, readEnv } from '../env';
import { consoleLogger } from '../logger';

/**
 * `pnpm --filter api igdb:smoke`: one real search and one Steam app id lookup
 * with the keys in `.env`. Manual, never in CI. Prints titles and ids only.
 */
loadDotEnv();
const igdb = createIgdbFromEnv(readEnv(process.env), consoleLogger);
const games = await igdb.searchGames('witcher', 5);
console.warn(`IGDB answered with ${games.length} games:`);
for (const game of games)
  console.warn(`- ${game.name} (${game.id}), cover: ${game.coverImageId ?? 'none'}`);
const steam = await igdb.findSteamGames([292030]);
console.warn(
  `Steam app 292030 (The Witcher 3) matched IGDB games: ${steam.map((m) => m.gameId).join(', ') || 'none'}`,
);

import { z } from 'zod';

export const STEAM_RETURN_URL = 'gameplan://steam';

export const STEAM_LINK_RESULTS = ['linked', 'failed', 'already_linked'] as const;

export const steamLinkResultSchema = z.enum(STEAM_LINK_RESULTS);
export type SteamLinkResult = z.infer<typeof steamLinkResultSchema>;

export const steamLinkStartResponseSchema = z.object({ url: z.url() });
export type SteamLinkStartResponse = z.infer<typeof steamLinkStartResponseSchema>;

export const steamLinkStatusSchema = z.object({
  linked: z.boolean(),
  linkedAt: z.iso.datetime().nullable(),
});
export type SteamLinkStatus = z.infer<typeof steamLinkStatusSchema>;

export const IMPORT_STATES = ['queued', 'running', 'done', 'failed'] as const;

export const IMPORT_FAILURES = [
  'private_profile',
  'not_linked',
  'invalid_steam_id',
  'unavailable',
] as const;

export const importSchema = z.object({
  id: z.uuid(),
  state: z.enum(IMPORT_STATES),
  reason: z.enum(IMPORT_FAILURES).nullable(),
  total: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  matched: z.number().int().nonnegative(),
  unmatched: z.number().int().nonnegative(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type Import = z.infer<typeof importSchema>;
export type ImportFailure = (typeof IMPORT_FAILURES)[number];

export const importResponseSchema = z.object({ import: importSchema.nullable() });
export type ImportResponse = z.infer<typeof importResponseSchema>;

export const unmatchedGameSchema = z.object({
  appId: z.number().int().positive(),
  name: z.string(),
});
export type UnmatchedGame = z.infer<typeof unmatchedGameSchema>;

export const unmatchedResponseSchema = z.object({ games: z.array(unmatchedGameSchema) });
export type UnmatchedResponse = z.infer<typeof unmatchedResponseSchema>;

export const unmatchedChoiceSchema = z.union([
  z.strictObject({ gameId: z.number().int().positive() }),
  z.strictObject({ ignore: z.literal(true) }),
]);
export type UnmatchedChoice = z.infer<typeof unmatchedChoiceSchema>;

import { z } from 'zod';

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

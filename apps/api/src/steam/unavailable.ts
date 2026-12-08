import type { ErrorResponse } from '@gameplan/contracts';
import type { Context } from 'hono';

export const steamUnavailable = (c: Context) =>
  c.json({ error: 'steam_unavailable' } satisfies ErrorResponse, 503);

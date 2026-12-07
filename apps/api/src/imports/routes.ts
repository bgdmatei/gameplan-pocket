import { unmatchedChoiceSchema } from '@gameplan/contracts';
import type { ErrorResponse, ImportResponse, UnmatchedResponse } from '@gameplan/contracts';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import { requireUser } from '../auth/middleware';
import { parseBody } from '../parse-body';
import type { UserVariables } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import type { ImportService } from './service';

const idSchema = z.uuid();
const appIdSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const notFound = (c: Context) =>
  c.json({ error: 'not_found', stale: false } satisfies ErrorResponse, 404);

const unavailable = (c: Context) =>
  c.json({ error: 'steam_unavailable' } satisfies ErrorResponse, 503);

export const createImportRoutes = (imports: ImportService | null, auth: AuthService) => {
  const routes = new Hono<{ Variables: UserVariables }>();
  routes.use('*', requireUser(auth));

  routes.post('/steam', async (c) => {
    if (imports === null) return unavailable(c);
    const started = await imports.start(c.get('user').userId);
    if (started === null) return c.json({ error: 'steam_not_linked' } satisfies ErrorResponse, 409);
    return c.json({ import: started } satisfies ImportResponse, 202);
  });

  routes.get('/latest', async (c) => {
    if (imports === null) return unavailable(c);
    return c.json({
      import: await imports.latest(c.get('user').userId),
    } satisfies ImportResponse);
  });

  routes.get('/unmatched', async (c) => {
    if (imports === null) return unavailable(c);
    return c.json({
      games: await imports.unmatched(c.get('user').userId),
    } satisfies UnmatchedResponse);
  });

  routes.post('/unmatched/:appId', async (c) => {
    if (imports === null) return unavailable(c);
    const appId = appIdSchema.safeParse(c.req.param('appId'));
    if (!appId.success) return notFound(c);
    const body = await parseBody(c, unmatchedChoiceSchema);
    if (!body.ok) return c.json(body.error, 400);
    const userId = c.get('user').userId;
    if ('ignore' in body.data) {
      return (await imports.ignore(userId, appId.data)) ? c.body(null, 204) : notFound(c);
    }
    const result = await imports.match(userId, appId.data, body.data.gameId);
    if (result === 'matched') return c.body(null, 204);
    if (result === 'unknown_game') {
      return c.json({ error: 'invalid_request', fields: ['gameId'] } satisfies ErrorResponse, 400);
    }
    if (result === 'unavailable') {
      return c.json({ error: 'catalog_unavailable' } satisfies ErrorResponse, 503);
    }
    return notFound(c);
  });

  routes.get('/:id', async (c) => {
    if (imports === null) return unavailable(c);
    const id = idSchema.safeParse(c.req.param('id'));
    const found = id.success ? await imports.byId(c.get('user').userId, id.data) : null;
    if (found === null) return notFound(c);
    return c.json({ import: found } satisfies ImportResponse);
  });

  return routes;
};

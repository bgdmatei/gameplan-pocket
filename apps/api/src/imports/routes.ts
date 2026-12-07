import type { ErrorResponse, ImportResponse } from '@gameplan/contracts';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import { requireUser } from '../auth/middleware';
import type { UserVariables } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import type { ImportService } from './service';

const idSchema = z.uuid();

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

  routes.get('/:id', async (c) => {
    if (imports === null) return unavailable(c);
    const id = idSchema.safeParse(c.req.param('id'));
    const found = id.success ? await imports.byId(c.get('user').userId, id.data) : null;
    if (found === null) {
      return c.json({ error: 'not_found', stale: false } satisfies ErrorResponse, 404);
    }
    return c.json({ import: found } satisfies ImportResponse);
  });

  return routes;
};

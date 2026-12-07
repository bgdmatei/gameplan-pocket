import type {
  ErrorResponse,
  SteamLinkResult,
  SteamLinkStartResponse,
  SteamLinkStatus,
} from '@gameplan/contracts';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { requireUser } from '../auth/middleware';
import type { UserVariables } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import type { SteamLinkService } from './link';

const APP_RETURN = 'gameplan://steam';

const backToApp = (c: Context, result: SteamLinkResult) =>
  c.redirect(`${APP_RETURN}?result=${result}`, 302);

const unavailable = (c: Context) =>
  c.json({ error: 'steam_unavailable' } satisfies ErrorResponse, 503);

export const createSteamRoutes = (steam: SteamLinkService | null, auth: AuthService) => {
  const routes = new Hono<{ Variables: UserVariables }>();
  const signedIn = requireUser(auth);

  routes.post('/link', signedIn, async (c) =>
    steam === null
      ? unavailable(c)
      : c.json({ url: await steam.start(c.get('user').userId) } satisfies SteamLinkStartResponse),
  );

  routes.get('/link', signedIn, async (c) =>
    steam === null
      ? unavailable(c)
      : c.json((await steam.status(c.get('user').userId)) satisfies SteamLinkStatus),
  );

  routes.delete('/link', signedIn, async (c) => {
    if (steam === null) return unavailable(c);
    await steam.unlink(c.get('user').userId);
    return c.body(null, 204);
  });

  routes.get('/callback', async (c) => {
    if (steam === null) return backToApp(c, 'failed');
    try {
      return backToApp(c, await steam.callback(c.req.query('nonce') ?? '', c.req.query()));
    } catch {
      return backToApp(c, 'failed');
    }
  });

  return routes;
};

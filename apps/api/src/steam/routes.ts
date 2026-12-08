import { STEAM_RETURN_URL } from '@gameplan/contracts';
import type { SteamLinkResult, SteamLinkStartResponse, SteamLinkStatus } from '@gameplan/contracts';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { requireUser } from '../auth/middleware';
import type { UserVariables } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import type { SteamLinkService } from './link';
import { steamUnavailable } from './unavailable';

const backToApp = (c: Context, result: SteamLinkResult) =>
  c.redirect(`${STEAM_RETURN_URL}?result=${result}`, 302);

export const createSteamRoutes = (steam: SteamLinkService | null, auth: AuthService) => {
  const routes = new Hono<{ Variables: UserVariables }>();
  const signedIn = requireUser(auth);
  if (steam === null) {
    routes.all('/link', signedIn, steamUnavailable);
    routes.get('/callback', (c) => backToApp(c, 'failed'));
    return routes;
  }

  routes.post('/link', signedIn, async (c) =>
    c.json({ url: await steam.start(c.get('user').userId) } satisfies SteamLinkStartResponse),
  );

  routes.get('/link', signedIn, async (c) =>
    c.json((await steam.status(c.get('user').userId)) satisfies SteamLinkStatus),
  );

  routes.delete('/link', signedIn, async (c) => {
    await steam.unlink(c.get('user').userId);
    return c.body(null, 204);
  });

  routes.get('/callback', async (c) => {
    try {
      return backToApp(c, await steam.callback(c.req.query('nonce') ?? '', c.req.query()));
    } catch {
      return backToApp(c, 'failed');
    }
  });

  return routes;
};

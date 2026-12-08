import {
  errorResponseSchema,
  importResponseSchema,
  steamLinkStartResponseSchema,
  steamLinkStatusSchema,
  unmatchedResponseSchema,
} from '@gameplan/contracts';
import type { Import, SteamLinkStatus, UnmatchedChoice, UnmatchedGame } from '@gameplan/contracts';
import { parseJson, sendRequest, sendSignedIn } from './http';
import type { HttpRequest, Schema, SessionAuth, SessionToken } from './http';

export type SteamResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'signed_out' }
  | { kind: 'offline' }
  | { kind: 'unavailable' }
  | { kind: 'not_linked' }
  | { kind: 'not_found' }
  | { kind: 'failed' };

type Failure = Exclude<SteamResult<never>, { kind: 'ok' }>;

export type SteamApiConfig = {
  baseUrl: string;
  appVersion: string;
  auth: SessionAuth;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

const TIMEOUT_MS = 15_000;

type Init = Pick<HttpRequest, 'method' | 'body'>;

const refusal = (status: number, text: string): Failure => {
  const body = errorResponseSchema.safeParse(parseJson(text));
  const code = body.success ? body.data.error : null;
  if (code === 'steam_unavailable') return { kind: 'unavailable' };
  if (code === 'steam_not_linked') return { kind: 'not_linked' };
  if (code === 'not_found') return { kind: 'not_found' };
  if (status >= 500) return { kind: 'offline' };
  return { kind: 'failed' };
};

const noToken = (token: SessionToken): Failure =>
  token.kind === 'offline' ? { kind: 'offline' } : { kind: 'signed_out' };

export const createSteamApi = ({
  baseUrl,
  appVersion,
  auth,
  fetch = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
}: SteamApiConfig) => {
  const call = async <T>(
    path: string,
    init: Init,
    schema: Schema<T> | null,
  ): Promise<SteamResult<T | null>> => {
    const answer = await sendSignedIn(auth, (accessToken) =>
      sendRequest({ baseUrl, appVersion, fetch, timeoutMs }, path, { ...init, accessToken }),
    );
    if (answer.kind === 'no_token') return noToken(answer.token);
    if (answer.kind === 'ended') return { kind: 'signed_out' };
    if (answer.kind === 'unreachable') return { kind: 'offline' };
    if (answer.status < 200 || answer.status > 299) return refusal(answer.status, answer.text);
    if (schema === null) return { kind: 'ok', value: null };
    const body = schema.safeParse(parseJson(answer.text));
    return body.success ? { kind: 'ok', value: body.data } : { kind: 'failed' };
  };

  const expect = async <T>(result: Promise<SteamResult<T | null>>): Promise<SteamResult<T>> => {
    const settled = await result;
    if (settled.kind !== 'ok') return settled;
    return settled.value === null ? { kind: 'failed' } : { kind: 'ok', value: settled.value };
  };

  return {
    status: (): Promise<SteamResult<SteamLinkStatus>> =>
      expect(call('/steam/link', { method: 'GET' }, steamLinkStatusSchema)),
    startLink: async (): Promise<SteamResult<string>> => {
      const started = await expect(
        call('/steam/link', { method: 'POST' }, steamLinkStartResponseSchema),
      );
      return started.kind === 'ok' ? { kind: 'ok', value: started.value.url } : started;
    },
    unlink: async (): Promise<SteamResult<null>> => call('/steam/link', { method: 'DELETE' }, null),
    startImport: async (): Promise<SteamResult<Import | null>> => {
      const started = await expect(
        call('/imports/steam', { method: 'POST' }, importResponseSchema),
      );
      return started.kind === 'ok' ? { kind: 'ok', value: started.value.import } : started;
    },
    latest: async (): Promise<SteamResult<Import | null>> => {
      const found = await expect(call('/imports/latest', { method: 'GET' }, importResponseSchema));
      return found.kind === 'ok' ? { kind: 'ok', value: found.value.import } : found;
    },
    choose: (appId: number, choice: UnmatchedChoice): Promise<SteamResult<null>> =>
      call(`/imports/unmatched/${String(appId)}`, { method: 'POST', body: choice }, null),
    unmatched: async (): Promise<SteamResult<readonly UnmatchedGame[]>> => {
      const listed = await expect(
        call('/imports/unmatched', { method: 'GET' }, unmatchedResponseSchema),
      );
      return listed.kind === 'ok' ? { kind: 'ok', value: listed.value.games } : listed;
    },
  };
};

export type SteamApi = ReturnType<typeof createSteamApi>;

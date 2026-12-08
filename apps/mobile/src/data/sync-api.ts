import {
  pullResponseSchema,
  pushResponseSchema,
  snapshotResponseSchema,
} from '@gameplan/contracts';
import type { SyncApi } from '@gameplan/sync';
import { parseJson, sendRequest, sendSignedIn } from './http';
import type { HttpRequest, Schema, SessionAuth } from './http';

/**
 * Why a sync request did not happen or came back unusable.
 * - `signed_out`, `ended`: there is no sign-in to sync for; sync stops until
 *   the player signs in again.
 * - `offline`: no connection, a timeout or a 5xx; try again later.
 * - `update_required`: the server no longer serves this build; sync stops until a newer one.
 * - `failed`: any other unusable answer, such as one that fails the contract.
 */
export type SyncFailure = 'signed_out' | 'ended' | 'offline' | 'update_required' | 'failed';

/** Thrown by the sync client: `syncOnce` takes a throwing transport (packages/sync). */
export class SyncRequestError extends Error {
  readonly kind: SyncFailure;

  constructor(kind: SyncFailure) {
    super(`Sync request ${kind}.`);
    this.name = 'SyncRequestError';
    this.kind = kind;
  }
}

export type SyncApiConfig = {
  baseUrl: string;
  appVersion: string;
  auth: SessionAuth;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** A push of 500 ops or a page of 500 rows takes longer than an auth call. */
const TIMEOUT_MS = 30_000;

type Init = Pick<HttpRequest, 'method' | 'body'>;

/**
 * The three sync routes, signed in with the session's token. A 401 refreshes
 * the session once and retries; a fresh token refused too ends the session,
 * as `checkSession` does. Bodies carry note text: none is ever logged here.
 */
export const createSyncApi = ({
  baseUrl,
  appVersion,
  auth,
  fetch = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
}: SyncApiConfig): SyncApi => {
  const call = async <T>(path: string, init: Init, schema: Schema<T>): Promise<T> => {
    const answer = await sendSignedIn(auth, (accessToken) =>
      sendRequest({ baseUrl, appVersion, fetch, timeoutMs }, path, { ...init, accessToken }),
    );
    if (answer.kind === 'no_token') throw new SyncRequestError(answer.token.kind);
    if (answer.kind === 'ended') throw new SyncRequestError('ended');
    if (answer.kind === 'unreachable') throw new SyncRequestError('offline');
    if (answer.status === 426) throw new SyncRequestError('update_required');
    if (answer.status >= 500) throw new SyncRequestError('offline');
    if (answer.status !== 200) throw new SyncRequestError('failed');
    const body = schema.safeParse(parseJson(answer.text));
    if (!body.success) throw new SyncRequestError('failed');
    return body.data;
  };

  return {
    push: (ops) => call('/sync/push', { method: 'POST', body: { ops } }, pushResponseSchema),
    pull: ({ after, limit }) =>
      call(
        `/sync/pull?${new URLSearchParams({ after: String(after), limit: String(limit) }).toString()}`,
        { method: 'GET' },
        pullResponseSchema,
      ),
    snapshot: ({ cursor, limit }) =>
      call(
        `/sync/snapshot?${new URLSearchParams({
          limit: String(limit),
          ...(cursor !== undefined && { cursor }),
        }).toString()}`,
        { method: 'GET' },
        snapshotResponseSchema,
      ),
  };
};

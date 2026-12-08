import { HEADERS, PROTOCOL_VERSION } from '@gameplan/contracts';

/** A token from the session, or why there is none (the session's `AccessToken`). */
export type SessionToken =
  { kind: 'ok'; token: string } | { kind: 'signed_out' | 'ended' | 'offline' };

/** What the client needs from the sign-in; the app passes the session (features/sync). */
export type SessionAuth = {
  accessToken: () => Promise<SessionToken>;
  /** The server refused this token: refresh once. */
  rejected: (accessToken: string) => Promise<SessionToken>;
  /** A fresh token was refused too: the account or device is gone. */
  end: () => Promise<void>;
};

export type Schema<T> = {
  safeParse: (value: unknown) => { success: true; data: T } | { success: false };
};

export type HttpRequest = {
  method: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  accessToken?: string;
};

export type HttpAnswer = { status: number; text: string };

export type HttpConfig = {
  baseUrl: string;
  appVersion: string;
  fetch: typeof fetch;
  timeoutMs: number;
};

export type SignedInAnswer =
  | ({ kind: 'answer' } & HttpAnswer)
  | { kind: 'unreachable' }
  | { kind: 'no_token'; token: Exclude<SessionToken, { kind: 'ok' }> }
  | { kind: 'ended' };

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export const sendRequest = async (
  { baseUrl, appVersion, fetch, timeoutMs }: HttpConfig,
  path: string,
  { method, body, accessToken }: HttpRequest,
): Promise<HttpAnswer | null> => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      signal: abort.signal,
      method,
      headers: {
        [HEADERS.appVersion]: appVersion,
        [HEADERS.protocolVersion]: String(PROTOCOL_VERSION),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(accessToken === undefined ? {} : { Authorization: `Bearer ${accessToken}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, text: await response.text() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export const sendSignedIn = async (
  auth: SessionAuth,
  send: (accessToken: string) => Promise<HttpAnswer | null>,
): Promise<SignedInAnswer> => {
  const first = await auth.accessToken();
  if (first.kind !== 'ok') return { kind: 'no_token', token: first };
  let answer = await send(first.token);
  if (answer?.status === 401) {
    const second = await auth.rejected(first.token);
    if (second.kind !== 'ok') return { kind: 'no_token', token: second };
    answer = await send(second.token);
    if (answer?.status === 401) {
      await auth.end();
      return { kind: 'ended' };
    }
  }
  return answer === null ? { kind: 'unreachable' } : { kind: 'answer', ...answer };
};

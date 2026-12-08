import {
  errorResponseSchema,
  meResponseSchema,
  refreshResponseSchema,
  verifyResponseSchema,
} from '@gameplan/contracts';
import type { ErrorResponse, VerifyRequest } from '@gameplan/contracts';
import { parseJson, sendRequest } from './http';
import type { HttpRequest, Schema } from './http';

/** The server's refusals the phone acts on, by the contract's own error codes. */
const REFUSALS = [
  'invalid_code',
  'device_conflict',
  'library_owner_mismatch',
] as const satisfies readonly ErrorResponse['error'][];
type Refusal = (typeof REFUSALS)[number];
const isRefusal = (code: string | null): code is Refusal =>
  REFUSALS.some((refusal) => refusal === code);

/**
 * Every outcome is a value, never a throw. `offline` means the server could
 * not be reached, or failed on its side; a session must survive it
 * (SPEC-auth-identity.md: never signed out for being offline). `failed` is
 * any other unusable answer.
 */
export type AuthResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'offline' }
  | { kind: 'unauthorized' }
  | { kind: Refusal }
  | { kind: 'failed' };

type Failure = Exclude<AuthResult<never>, { kind: 'ok' }>;

export type AuthApiConfig = {
  baseUrl: string;
  appVersion: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/**
 * A server that never answers reads as offline after this long, rather than
 * spinning forever. A refresh cut off after the server rotated it is covered
 * by the 30-second grace window (decision 5).
 */
const TIMEOUT_MS = 15_000;

/** The auth routes. Bodies hold emails, codes and tokens: none are ever logged here. */
export const createAuthApi = ({
  baseUrl,
  appVersion,
  fetch = globalThis.fetch,
  timeoutMs = TIMEOUT_MS,
}: AuthApiConfig) => {
  /** The answer's text, or which way it failed. */
  const send = async (
    path: string,
    init: HttpRequest,
  ): Promise<{ kind: 'ok'; text: string } | Failure> => {
    const answer = await sendRequest({ baseUrl, appVersion, fetch, timeoutMs }, path, init);
    if (answer === null) return { kind: 'offline' };
    const { status, text } = answer;
    if (status >= 200 && status <= 299) return { kind: 'ok', text };

    const error = errorResponseSchema.safeParse(parseJson(text));
    const code = error.success ? error.data.error : null;
    if ((status === 401 || status === 409) && isRefusal(code)) {
      return { kind: code };
    }
    if (status === 401) return { kind: 'unauthorized' };
    // A 5xx is the server's trouble, not the session's: treated like offline.
    return status >= 500 ? { kind: 'offline' } : { kind: 'failed' };
  };

  const parsed = async <T>(
    path: string,
    init: HttpRequest,
    schema: Schema<T>,
  ): Promise<AuthResult<T>> => {
    const result = await send(path, init);
    if (result.kind !== 'ok') return result;
    const body = schema.safeParse(parseJson(result.text));
    return body.success ? { kind: 'ok', value: body.data } : { kind: 'failed' };
  };

  const bodiless = async (path: string, init: HttpRequest): Promise<AuthResult<void>> => {
    const result = await send(path, init);
    return result.kind === 'ok' ? { kind: 'ok', value: undefined } : result;
  };

  return {
    requestCode: (email: string) => bodiless('/auth/code', { method: 'POST', body: { email } }),
    verify: (request: VerifyRequest) =>
      parsed('/auth/verify', { method: 'POST', body: request }, verifyResponseSchema),
    refresh: (refreshToken: string) =>
      parsed('/auth/refresh', { method: 'POST', body: { refreshToken } }, refreshResponseSchema),
    logout: (refreshToken: string) =>
      bodiless('/auth/logout', { method: 'POST', body: { refreshToken } }),
    me: (accessToken: string) => parsed('/me', { method: 'GET', accessToken }, meResponseSchema),
  };
};

export type AuthApi = ReturnType<typeof createAuthApi>;

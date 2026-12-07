import { isSteamId } from './client';

export const STEAM_OPENID = 'https://steamcommunity.com/openid/login';

const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const IDENTIFIER_SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const MUST_BE_SIGNED = [
  'op_endpoint',
  'claimed_id',
  'identity',
  'return_to',
  'response_nonce',
  'assoc_handle',
];

export const steamLoginUrl = (returnTo: string, realm: string): string => {
  const url = new URL(STEAM_OPENID);
  url.search = new URLSearchParams({
    'openid.ns': OPENID_NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': realm,
    'openid.identity': IDENTIFIER_SELECT,
    'openid.claimed_id': IDENTIFIER_SELECT,
  }).toString();
  return url.toString();
};

export const claimedSteamId = (
  params: Readonly<Record<string, string>>,
  returnTo: string,
): string | null => {
  const claimed = CLAIMED_ID.exec(params['openid.claimed_id'] ?? '');
  const steamId = claimed?.[1];
  const signed = (params['openid.signed'] ?? '').split(',');
  const valid =
    params['openid.ns'] === OPENID_NS &&
    params['openid.mode'] === 'id_res' &&
    params['openid.op_endpoint'] === STEAM_OPENID &&
    params['openid.identity'] === params['openid.claimed_id'] &&
    params['openid.return_to'] === returnTo &&
    MUST_BE_SIGNED.every((field) => signed.includes(field)) &&
    steamId !== undefined &&
    isSteamId(steamId);
  return valid ? steamId : null;
};

export const confirmedBySteam = async (
  params: Readonly<Record<string, string>>,
  fetch: typeof globalThis.fetch,
): Promise<boolean> => {
  const body = new URLSearchParams(
    Object.entries(params).filter(([name]) => name.startsWith('openid.')),
  );
  body.set('openid.mode', 'check_authentication');
  try {
    const response = await fetch(STEAM_OPENID, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    return (await response.text()).split('\n').some((line) => line.trim() === 'is_valid:true');
  } catch {
    return false;
  }
};

import { describe, expect, it } from 'vitest';
import { readEnv } from '../env';
import { createSteamFromEnv } from './create';

const valid = {
  DATABASE_URL: 'postgres://app:hunter2@db/app',
  TWITCH_CLIENT_ID: 'client-id',
  TWITCH_CLIENT_SECRET: 'client-secret',
  CATALOG_API_KEY: 'k'.repeat(16),
  JWT_SECRET: 'j'.repeat(32),
  CODE_SECRET: 'c'.repeat(32),
  EMAIL_TRANSPORT: 'console',
};
const STEAM_API_KEY = 'A1B2C3D4E5F60718293A4B5C6D7E8F90';
const PUBLIC_URL = 'https://gameplan-api.onrender.com';

describe('Steam on the server', () => {
  it.each([
    { set: { STEAM_API_KEY, PUBLIC_URL }, on: true },
    { set: { STEAM_API_KEY }, on: false },
    { set: { PUBLIC_URL }, on: false },
  ])('is on only with both a key and a public URL: $set', ({ set, on }) => {
    expect(createSteamFromEnv(readEnv({ ...valid, ...set })) !== null).toBe(on);
  });
});

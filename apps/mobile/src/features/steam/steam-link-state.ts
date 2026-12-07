import { getSyncState, updateSyncState } from '@gameplan/storage';
import type { StorageAdapter } from '@gameplan/storage';
import { steamApi } from './steam-client';

export const rememberSteamLink = async (adapter: StorageAdapter, linked: boolean) => {
  if ((await getSyncState(adapter)).steamLinked === linked) return;
  await updateSyncState(adapter, { steamLinked: linked });
};

export const refreshSteamLink = async (adapter: StorageAdapter) => {
  const status = await steamApi.status();
  if (status.kind === 'ok') await rememberSteamLink(adapter, status.value.linked);
};

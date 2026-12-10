import * as SplashScreen from 'expo-splash-screen';

export const SPLASH_FALLBACK_MS = 3_000;

let hidden = false;
let fallback: ReturnType<typeof setTimeout> | null = null;

export const isSplashHidden = (): boolean => hidden;

export const hideSplash = (): void => {
  if (hidden) return;
  hidden = true;
  if (fallback !== null) clearTimeout(fallback);
  requestAnimationFrame(() => SplashScreen.hide());
};

export const startSplashFallback = (): void => {
  if (hidden || fallback !== null) return;
  fallback = setTimeout(hideSplash, SPLASH_FALLBACK_MS);
};

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

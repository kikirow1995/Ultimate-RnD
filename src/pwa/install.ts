// STUB — to be replaced by the PWA/data agent (G). Keep the export names and signatures.
export type InstallPlatform = 'ios' | 'android' | 'desktop' | 'other';

export interface InstallState {
  /** Running as an installed app (standalone display mode). */
  installed: boolean;
  /** The browser offered a native install prompt (Chrome/Edge/Android). */
  canPrompt: boolean;
  platform: InstallPlatform;
}

export function useInstallState(): InstallState {
  return { installed: false, canPrompt: false, platform: 'other' };
}

/** Show the native install prompt. Resolves true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  return false;
}

/** Open the "Add to Home Screen" sheet (step-by-step for iOS Safari, native prompt elsewhere). */
export function openInstallSheet(): void {}

/**
 * Which device and browser the app is running in, for install instructions. Pure: pass the
 * user agent (and touch points, for iPads that present themselves as Macs).
 */

export type InstallPlatform = 'ios' | 'android' | 'desktop' | 'other';
export type InstallBrowser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'other';

export interface PlatformInfo {
  platform: InstallPlatform;
  browser: InstallBrowser;
  /** iPad or Android tablet. */
  tablet: boolean;
  /** A browser inside another app (Instagram, Facebook, Gmail…) that can't install web apps. */
  inApp: boolean;
  /**
   * iOS/iPadOS version where known, as major + minor / 100 (16.4 → 16.04). Safari 26 reports a
   * frozen OS version in its user agent, so Safari's own version is used when it is higher.
   */
  iosVersion?: number;
}

const IN_APP = /\b(FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|Snapchat|Twitter|musical_ly|TikTok|Pinterest|GSA\/|MicroMessenger|WhatsApp)\b/i;

export function detectPlatform(env: { ua: string; maxTouchPoints?: number }): PlatformInfo {
  const ua = env.ua || '';
  const touch = env.maxTouchPoints ?? 0;

  const iPadDesktopMode = /Macintosh/.test(ua) && touch > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadDesktopMode) {
    const osMatch = /OS (\d+)_(\d+)/.exec(ua);
    const os = osMatch ? Number(osMatch[1]) + Number(osMatch[2]) / 100 : 0;
    const safariMatch = /Version\/(\d+)(?:\.(\d+))?/.exec(ua);
    const safariVersion = safariMatch ? Number(safariMatch[1]) + Number(safariMatch[2] ?? 0) / 100 : 0;
    let browser: InstallBrowser = 'other';
    if (/CriOS\//.test(ua)) browser = 'chrome';
    else if (/EdgiOS\//.test(ua)) browser = 'edge';
    else if (/FxiOS\//.test(ua)) browser = 'firefox';
    else if (/OPiOS\/|OPT\//.test(ua)) browser = 'opera';
    else if (/Version\/[\d.]+.*Safari\//.test(ua) && !IN_APP.test(ua)) browser = 'safari';
    const version = Math.max(os, safariVersion) || undefined;
    return { platform: 'ios', browser, tablet: /iPad/.test(ua) || iPadDesktopMode, inApp: IN_APP.test(ua), iosVersion: version };
  }

  if (/Android/i.test(ua)) {
    let browser: InstallBrowser = 'other';
    if (/SamsungBrowser\//.test(ua)) browser = 'samsung';
    else if (/EdgA\//.test(ua)) browser = 'edge';
    else if (/OPR\/|Opera/.test(ua)) browser = 'opera';
    else if (/Firefox\//.test(ua)) browser = 'firefox';
    else if (/Chrome\//.test(ua) && !/; wv\)/.test(ua)) browser = 'chrome';
    return { platform: 'android', browser, tablet: !/Mobile/.test(ua), inApp: IN_APP.test(ua) || /; wv\)/.test(ua) };
  }

  if (/Windows NT|Macintosh|X11|Linux|CrOS/.test(ua)) {
    let browser: InstallBrowser = 'other';
    if (/Edg\//.test(ua)) browser = 'edge';
    else if (/OPR\//.test(ua)) browser = 'opera';
    else if (/Firefox\//.test(ua)) browser = 'firefox';
    else if (/Chrome\//.test(ua)) browser = 'chrome';
    else if (/Version\/[\d.]+.*Safari\//.test(ua)) browser = 'safari';
    return { platform: 'desktop', browser, tablet: false, inApp: false };
  }

  return { platform: 'other', browser: 'other', tablet: false, inApp: false };
}

/** iOS browsers other than Safari can add to the Home Screen from their share menu since iOS 16.4. */
export function iosShareMenuInstalls(info: Pick<PlatformInfo, 'platform'> & Partial<Pick<PlatformInfo, 'browser' | 'inApp' | 'iosVersion'>>): boolean {
  return info.platform === 'ios' && !info.inApp && (info.browser === 'safari' || (info.iosVersion ?? 0) >= 16.04);
}

export function currentPlatform(): PlatformInfo {
  if (typeof navigator === 'undefined') return { platform: 'other', browser: 'other', tablet: false, inApp: false };
  return detectPlatform({ ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints });
}

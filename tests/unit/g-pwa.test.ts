import { describe, expect, it } from 'vitest';
import { parseShareTarget, stripShareParams, MAX_SHARED_TOPIC } from '@/pwa/shareTarget';
import { detectPlatform, iosShareMenuInstalls } from '@/pwa/platform';
import { pickGuide } from '@/pwa/installGuides';
import type { InstallState } from '@/pwa/install';

const qs = (p: Record<string, string>) => `?${new URLSearchParams(p).toString()}`;

describe('parseShareTarget', () => {
  it('returns null without share parameters', () => {
    expect(parseShareTarget('')).toBeNull();
    expect(parseShareTarget('?foo=1')).toBeNull();
    expect(parseShareTarget(qs({ title: '  ', text: '' }))).toBeNull();
  });

  it('combines title and url', () => {
    expect(parseShareTarget(qs({ title: 'Why batteries got cheap', url: 'https://example.com/a' }))).toEqual({
      topic: 'Why batteries got cheap https://example.com/a',
    });
  });

  it('finds a URL inside the text (Android often shares it that way)', () => {
    expect(parseShareTarget(qs({ text: 'Look at this https://news.site/story?id=1 so cool' }))).toEqual({
      topic: 'Look at this so cool https://news.site/story?id=1',
    });
  });

  it('drops a title that the text repeats, and joins different ones', () => {
    expect(parseShareTarget(qs({ title: 'Solar', text: 'Solar power in 2026' }))?.topic).toBe('Solar power in 2026');
    expect(parseShareTarget(qs({ title: 'Heat pumps', text: 'Are they worth it?' }))?.topic).toBe('Heat pumps — Are they worth it?');
  });

  it('ignores non-web URLs and caps the length', () => {
    expect(parseShareTarget(qs({ url: 'javascript:alert(1)', title: 'x' }))?.topic).toBe('x');
    const long = parseShareTarget(qs({ text: 'word '.repeat(600) }))!.topic;
    expect(long.length).toBeLessThanOrEqual(MAX_SHARED_TOPIC);
    expect(long.endsWith('…')).toBe(true);
  });

  it('strips only the share parameters from the URL', () => {
    expect(stripShareParams({ pathname: '/app/', search: '?title=a&text=b&url=c&keep=1', hash: '#/new' })).toBe('/app/?keep=1#/new');
    expect(stripShareParams({ pathname: '/', search: '?title=a', hash: '' })).toBe('/');
  });
});

const UA = {
  iphoneSafari18: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneSafari26: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1',
  iphoneChromeOld: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/108.0 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 320.0.0.34.109',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  androidSamsung: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
};

describe('detectPlatform', () => {
  it('recognises iPhone browsers and versions', () => {
    expect(detectPlatform({ ua: UA.iphoneSafari18 })).toMatchObject({ platform: 'ios', browser: 'safari', tablet: false, inApp: false, iosVersion: 18.05 });
    expect(detectPlatform({ ua: UA.iphoneSafari26 }).iosVersion).toBe(26);
    expect(detectPlatform({ ua: UA.iphoneChrome })).toMatchObject({ platform: 'ios', browser: 'chrome' });
    expect(detectPlatform({ ua: UA.iphoneInstagram })).toMatchObject({ platform: 'ios', inApp: true });
  });

  it('treats an iPad in desktop mode (Mac UA + touch) as iOS', () => {
    expect(detectPlatform({ ua: UA.ipadDesktop, maxTouchPoints: 5 })).toMatchObject({ platform: 'ios', browser: 'safari', tablet: true });
    expect(detectPlatform({ ua: UA.macSafari, maxTouchPoints: 0 })).toMatchObject({ platform: 'desktop', browser: 'safari' });
  });

  it('recognises Android and desktop browsers', () => {
    expect(detectPlatform({ ua: UA.androidChrome })).toMatchObject({ platform: 'android', browser: 'chrome', tablet: false });
    expect(detectPlatform({ ua: UA.androidSamsung })).toMatchObject({ platform: 'android', browser: 'samsung' });
    expect(detectPlatform({ ua: UA.androidTablet })).toMatchObject({ platform: 'android', tablet: true });
    expect(detectPlatform({ ua: UA.windowsEdge })).toMatchObject({ platform: 'desktop', browser: 'edge' });
    expect(detectPlatform({ ua: UA.macFirefox })).toMatchObject({ platform: 'desktop', browser: 'firefox' });
    expect(detectPlatform({ ua: 'curl/8' })).toMatchObject({ platform: 'other' });
  });

  it('knows when other iOS browsers can add to the Home Screen', () => {
    expect(iosShareMenuInstalls(detectPlatform({ ua: UA.iphoneChrome }))).toBe(true);
    expect(iosShareMenuInstalls(detectPlatform({ ua: UA.iphoneChromeOld }))).toBe(false);
    expect(iosShareMenuInstalls(detectPlatform({ ua: UA.iphoneInstagram }))).toBe(false);
  });
});

describe('pickGuide', () => {
  const state = (ua: string, extra: Partial<InstallState> = {}): InstallState => ({ installed: false, canPrompt: false, ...detectPlatform({ ua }), ...extra });

  it('chooses the right guide for each browser', () => {
    expect(pickGuide(state(UA.iphoneSafari18)).id).toBe('ios-safari');
    expect(pickGuide(state(UA.iphoneSafari26)).id).toBe('ios-safari-26');
    expect(pickGuide(state(UA.iphoneChrome)).id).toBe('ios-other');
    expect(pickGuide(state(UA.iphoneChromeOld)).id).toBe('ios-open-safari');
    expect(pickGuide(state(UA.iphoneInstagram)).id).toBe('in-app');
    expect(pickGuide(state(UA.androidChrome)).id).toBe('android');
    expect(pickGuide(state(UA.androidSamsung)).id).toBe('android-samsung');
    expect(pickGuide(state(UA.windowsEdge)).id).toBe('desktop-chromium');
    expect(pickGuide(state(UA.macSafari)).id).toBe('desktop-safari');
    expect(pickGuide(state(UA.macFirefox))).toMatchObject({ id: 'desktop-unsupported', supported: false, copyLink: true });
  });

  it('gives iOS Safari three illustrated steps', () => {
    const g = pickGuide(state(UA.iphoneSafari18));
    expect(g.steps).toHaveLength(3);
    expect(g.steps.every((s) => s.art)).toBe(true);
  });
});

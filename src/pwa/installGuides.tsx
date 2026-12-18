/** Step-by-step install instructions for each platform and browser. */
import type { ReactNode } from 'react';
import type { InstallState } from './install';
import { iosShareMenuInstalls } from './platform';
import { AddConfirm, BrowserBar, BrowserMenu, MacFileMenu, SafariCompactBar, SafariToolbar, ShareSheetRows } from './installArt';

export interface GuideStep {
  text: ReactNode;
  art?: ReactNode;
}

export interface Guide {
  /** Stable id (used by tests and screenshots). */
  id: string;
  /** Heading above the steps. */
  title: string;
  intro?: ReactNode;
  steps: GuideStep[];
  /** Small print under the steps. */
  note?: ReactNode;
  /** Offer a "Copy link" button (to open the page in another browser). */
  copyLink?: boolean;
  /** Whether this browser can install at all. */
  supported: boolean;
}

const b = (s: string) => <b>{s}</b>;

export function pickGuide(s: InstallState): Guide {
  const browser = s.browser ?? 'other';

  if (s.inApp) {
    return {
      id: 'in-app',
      title: 'Open in your browser first',
      intro: 'You’re in another app’s built-in browser, which can’t add apps to your Home Screen.',
      steps: [
        { text: <>Tap {b('⋯')} or the share button in this app and choose {b(s.platform === 'ios' ? 'Open in Safari' : 'Open in browser')}.</> },
        { text: <>In the browser, open this guide again from {b('Settings → Install app')}.</> },
      ],
      copyLink: true,
      supported: false,
    };
  }

  if (s.platform === 'ios') {
    if (browser === 'safari') {
      const v26 = (s.iosVersion ?? 0) >= 26;
      return {
        id: v26 ? 'ios-safari-26' : 'ios-safari',
        title: 'Add to your Home Screen',
        steps: [
          v26
            ? { text: <>Tap {b('⋯')} next to the address bar, then {b('Share')}.</>, art: <SafariCompactBar /> }
            : s.tablet
              ? { text: <>Tap the {b('Share')} button at the top right of Safari.</>, art: <BrowserBar highlight="share" /> }
              : { text: <>Tap the {b('Share')} button in Safari’s toolbar.</>, art: <SafariToolbar /> },
          { text: <>Scroll down and tap {b('Add to Home Screen')}.</>, art: <ShareSheetRows /> },
          v26
            ? { text: <>Keep {b('Open as Web App')} on, then tap {b('Add')}.</>, art: <AddConfirm webAppToggle /> }
            : { text: <>Tap {b('Add')}. Ultimate R&amp;D appears on your Home Screen.</>, art: <AddConfirm /> },
        ],
        supported: true,
      };
    }
    if (iosShareMenuInstalls(s)) {
      const where =
        browser === 'chrome' ? <>the {b('Share')} button in the address bar</> : browser === 'firefox' ? <>the menu {b('≡')}, then {b('Share')}</> : <>{b('⋯')}, then {b('Share')}</>;
      return {
        id: 'ios-other',
        title: 'Add to your Home Screen',
        steps: [
          { text: <>Tap {where}.</>, art: browser === 'chrome' ? <BrowserBar highlight="share" /> : undefined },
          { text: <>Choose {b('Add to Home Screen')}. You may need to tap {b('More')} or scroll first.</>, art: <ShareSheetRows /> },
          { text: <>Tap {b('Add')}.</>, art: <AddConfirm /> },
        ],
        note: 'Prefer Safari? Open this page there and use Share → Add to Home Screen.',
        copyLink: true,
        supported: true,
      };
    }
    return {
      id: 'ios-open-safari',
      title: 'Open in Safari to install',
      intro: 'On this version of iOS, only Safari can add apps to the Home Screen.',
      steps: [
        { text: <>Copy this page’s link with the button below.</> },
        { text: <>Open {b('Safari')}, paste it into the address bar and go.</> },
        { text: <>Tap {b('Share')}, then {b('Add to Home Screen')}.</>, art: <SafariToolbar /> },
      ],
      copyLink: true,
      supported: false,
    };
  }

  if (s.platform === 'android') {
    if (browser === 'samsung') {
      return {
        id: 'android-samsung',
        title: 'Use the browser menu',
        steps: [
          { text: <>Tap the menu {b('≡')} at the bottom of the screen.</>, art: <BrowserBar highlight="samsung-menu" /> },
          { text: <>Tap {b('Add page to')}, then {b('Home screen')}.</>, art: <BrowserMenu items={['Bookmarks', 'Add page to', 'Downloads']} active="Add page to" /> },
          { text: <>Tap {b('Add')}.</> },
        ],
        supported: true,
      };
    }
    if (browser === 'firefox') {
      return {
        id: 'android-firefox',
        title: 'Use the browser menu',
        steps: [
          { text: <>Tap the menu {b('⋮')}.</>, art: <BrowserBar highlight="menu" /> },
          { text: <>Tap {b('Add app to Home screen')}.</>, art: <BrowserMenu items={['New tab', 'Add app to Home screen', 'Settings']} active="Add app to Home screen" /> },
          { text: <>Tap {b('Add')}.</> },
        ],
        supported: true,
      };
    }
    return {
      id: 'android',
      title: 'Use the browser menu',
      steps: [
        { text: <>Tap the menu {b('⋮')} at the top right{browser === 'edge' ? <> (in Edge, {b('⋯')} at the bottom)</> : null}.</>, art: <BrowserBar highlight="menu" /> },
        { text: <>Tap {b('Add to Home screen')} or {b('Install app')}.</>, art: <BrowserMenu items={['New tab', 'Bookmarks', 'Add to Home screen']} active="Add to Home screen" /> },
        { text: <>Tap {b('Install')}. Ultimate R&amp;D appears with your other apps.</> },
      ],
      supported: true,
    };
  }

  if (s.platform === 'desktop') {
    if (browser === 'chrome' || browser === 'edge' || browser === 'opera') {
      return {
        id: 'desktop-chromium',
        title: 'Install from the browser',
        steps: [
          { text: <>Click the {b('install')} icon at the right of the address bar.</>, art: <BrowserBar desktop highlight="install" /> },
          {
            text:
              browser === 'edge' ? (
                <>Or open the menu {b('⋯')} → {b('Apps')} → {b('Install this site as an app')}.</>
              ) : browser === 'chrome' ? (
                <>Or open the menu {b('⋮')} → {b('Cast, save and share')} → {b('Install page as app')}.</>
              ) : (
                <>Or look for {b('Install')} in the browser menu.</>
              ),
          },
          { text: <>It opens in its own window, from your dock, taskbar or Start menu.</> },
        ],
        supported: true,
      };
    }
    if (browser === 'safari') {
      return {
        id: 'desktop-safari',
        title: 'Add to your Dock',
        steps: [
          { text: <>In the menu bar, choose {b('File')} → {b('Add to Dock…')}</>, art: <MacFileMenu /> },
          { text: <>Click {b('Add')}. Ultimate R&amp;D opens from your Dock like any other app.</> },
        ],
        note: 'Needs macOS Sonoma or later. You can also use Share → Add to Dock.',
        supported: true,
      };
    }
    return {
      id: 'desktop-unsupported',
      title: 'This browser can’t install apps',
      intro: (
        <>
          {browser === 'firefox' ? 'Firefox' : 'This browser'} can’t install web apps on a computer. Open Ultimate R&amp;D in {b('Chrome')}, {b('Edge')} or {b('Safari')} to
          install it, or keep using it in this tab: everything works the same.
        </>
      ),
      steps: [],
      copyLink: true,
      supported: false,
    };
  }

  return {
    id: 'other',
    title: 'Add to your Home Screen',
    steps: [
      { text: <>Open your browser’s menu or share button.</> },
      { text: <>Look for {b('Install app')} or {b('Add to Home Screen')}.</> },
      { text: <>Confirm, then open Ultimate R&amp;D from your Home Screen.</> },
    ],
    supported: true,
  };
}

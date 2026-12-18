// STUB — to be replaced by the settings/onboarding agent (E2). Keep the export name.
import { Button } from '@/components/ui';
import { useSettings } from '@/stores/settings';
import { go, paths } from '@/app/paths';

/** First-run onboarding: welcome, connect Claude, defaults, install tips, first research. */
export function WelcomePage() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <Button
        onClick={() => {
          useSettings.getState().set({ onboarded: true });
          go(paths.home, { replace: true });
        }}
      >
        Get started
      </Button>
    </div>
  );
}

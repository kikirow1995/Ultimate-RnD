/**
 * First-run onboarding (/welcome, full screen): welcome, connect Claude, research team,
 * Home Screen, first research. Finishing or skipping marks the app as onboarded and
 * leaves this route.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui';
import { Wordmark } from '@/components/Brand';
import { go, paths } from '@/app/paths';
import { cn } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import { openOrAddSample } from '@/features/settings/sample';
import { EASE_OUT, useCalmMotion } from './motion';
import { HeroStep } from './steps/HeroStep';
import { ConnectStep } from './steps/ConnectStep';
import { PlanStep } from './steps/PlanStep';
import { TeamStep } from './steps/TeamStep';
import { HomeScreenStep } from './steps/HomeScreenStep';
import { FirstResearchStep } from './steps/FirstResearchStep';
import { HOSTED } from '@/lib/hosted';

/** Inside Claude there is no app to install. */
const STEPS = HOSTED ? (['hero', 'connect', 'team', 'first'] as const) : (['hero', 'connect', 'team', 'install', 'first'] as const);
const LABELS: Record<(typeof STEPS)[number], string> = {
  hero: 'Welcome',
  connect: HOSTED ? 'Your Claude plan' : 'Connect Claude',
  team: 'Your research team',
  install: 'Home Screen',
  first: 'First research',
};
const STEP_LABELS = STEPS.map((s) => LABELS[s]);
const LAST = STEPS.length - 1;
const CONNECT_STEP = 1;

/** Mark onboarding done, then leave /welcome without leaving it in history. */
function complete(path: string) {
  useSettings.getState().set({ onboarded: true });
  go(path, { replace: true });
}

function useScrolled(threshold = 8): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);
  return scrolled;
}

function ProgressDots({ step, reached, onSelect }: { step: number; reached: number; onSelect: (i: number) => void }) {
  return (
    <nav aria-label="Setup progress">
      <ol className="flex items-center">
        {STEP_LABELS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={i > reached}
              aria-current={i === step ? 'step' : undefined}
              aria-label={`Step ${i + 1} of ${STEP_LABELS.length}: ${label}`}
              onClick={() => onSelect(i)}
              className="grid h-11 min-w-6 place-items-center px-[3px] disabled:cursor-default"
            >
              <span
                className={cn(
                  'block h-[7px] rounded-full transition-[width,background-color,opacity] duration-300',
                  i === step ? 'w-6 bg-accent-gradient' : 'w-[7px]',
                  i !== step && (i <= reached ? 'bg-fg-subtle/70' : 'bg-line-strong'),
                )}
              />
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Moves focus to the new step's heading so screen readers announce it, unless something inside already took focus. */
function FocusOnMount({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!enabled) return;
    const id = requestAnimationFrame(() => {
      const root = ref.current;
      if (!root || root.contains(document.activeElement)) return;
      root.querySelector<HTMLElement>('[data-step-heading]')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [enabled]);
  return <div ref={ref}>{children}</div>;
}

export function WelcomePage() {
  const calm = useCalmMotion();
  const scrolled = useScrolled();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [reached, setReached] = useState(0);
  const [navigated, setNavigated] = useState(false);

  const goTo = (next: number) => {
    if (next === step || next < 0 || next > LAST) return;
    setNavigated(true);
    setDirection(next > step ? 1 : -1);
    setStep(next);
    setReached((r) => Math.max(r, next));
  };
  const next = () => goTo(step + 1);

  const exploring = useRef(false);
  const exploreSample = async () => {
    // One sample, even if the button is tapped twice.
    if (exploring.current) return;
    exploring.current = true;
    try {
      const { doc } = await openOrAddSample();
      complete(paths.doc(doc.id));
    } catch {
      toast({ tone: 'danger', title: 'Couldn’t open the sample', description: 'You can add it any time in Settings → Data.' });
      complete(paths.home);
    }
  };

  const startResearch = (topic: string, templateId?: string) => {
    useUI.getState().setComposerPrefill(templateId ? { topic, templateId } : { topic });
    complete(paths.newResearch);
  };

  const body = (() => {
    switch (STEPS[step]) {
      case 'hero':
        return <HeroStep onNext={next} onRestore={() => complete(paths.settings('data'))} />;
      case 'connect':
        return HOSTED ? <PlanStep onNext={next} onExploreSample={() => void exploreSample()} /> : <ConnectStep onNext={next} onExploreSample={() => void exploreSample()} />;
      case 'team':
        return <TeamStep onNext={next} />;
      case 'install':
        return <HomeScreenStep onNext={next} />;
      default:
        return (
          <FirstResearchStep
            onStart={startResearch}
            onExploreSample={() => void exploreSample()}
            onFinish={() => complete(paths.home)}
            onAddKey={() => goTo(CONNECT_STEP)}
          />
        );
    }
  })();

  const offset = calm ? 0 : 44;

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(70%_60%_at_50%_0%,color-mix(in_oklab,var(--accent)_16%,transparent),transparent)]"
        aria-hidden
      />
      <header
        className={cn(
          'sticky top-0 z-30 pt-safe transition-[background-color,border-color,backdrop-filter] duration-200',
          scrolled ? 'glass hairline-b' : 'border-b border-transparent',
        )}
      >
        <div className="mx-auto grid h-14 max-w-[1080px] grid-cols-[1fr_auto_1fr] items-center px-2 sm:px-5">
          <div className="justify-self-start">
            {step > 0 ? (
              <Button variant="ghost" size="sm" icon={ChevronLeft} onClick={() => goTo(step - 1)} className="pl-2">
                Back
              </Button>
            ) : (
              <div className="ml-2 hidden sm:block">
                <Wordmark />
              </div>
            )}
          </div>
          <ProgressDots step={step} reached={reached} onSelect={goTo} />
          <div className="justify-self-end">
            {step < LAST && (
              <Button variant="ghost" size="sm" onClick={() => complete(paths.home)}>
                Skip
              </Button>
            )}
          </div>
        </div>
      </header>

      <AnimatePresence mode="wait" initial={false} custom={direction} onExitComplete={() => window.scrollTo(0, 0)}>
        <motion.div
          key={step}
          custom={direction}
          variants={{
            enter: (dir: number) => ({ opacity: 0, x: dir * offset }),
            center: { opacity: 1, x: 0 },
            exit: (dir: number) => ({ opacity: 0, x: dir * -offset }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: calm ? 0.15 : 0.3, ease: EASE_OUT }}
        >
          <FocusOnMount enabled={navigated}>{body}</FocusOnMount>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

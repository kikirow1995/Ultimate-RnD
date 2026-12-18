/** Step 4: install the app and opt in to "research is ready" notifications. */
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui';
import { Logo, folderColorVar } from '@/components/Brand';
import { useInstallState } from '@/pwa/install';
import type { FolderColor } from '@/types';
import { InstallGuide } from '@/features/settings/install/InstallGuide';
import { NotificationCard } from '@/features/settings/research/notifications';
import { StepHeading, StepLayout } from '../StepLayout';
import { useCalmMotion } from '../motion';

/** Placeholder apps around ours; null is where Ultimate R&D lands. */
const GRID: (FolderColor | null)[] = ['blue', 'green', 'amber', 'pink', 'violet', 'slate', 'teal', 'orange', 'cyan', null, 'red', 'lime'];
const DOCK: FolderColor[] = ['green', 'blue', 'amber', 'indigo'];

function AppTile({ color }: { color: FolderColor }) {
  return (
    <span
      className="aspect-square w-full rounded-[7px]"
      style={{ background: `color-mix(in oklab, ${folderColorVar(color)} 38%, var(--surface-3))` }}
    />
  );
}

function HomeScreenArt() {
  const reduce = useCalmMotion();
  return (
    <div className="relative mx-auto mb-6 h-[176px] w-[120px] sm:mb-7 sm:h-[196px] sm:w-[134px]" aria-hidden>
      <div className="absolute inset-[-30%] rounded-full bg-accent-gradient opacity-25 blur-3xl" />
      <div className="relative flex h-full flex-col rounded-[24px] border border-line-strong bg-surface-2 px-2.5 pt-3.5 pb-2.5 shadow-pop">
        <span className="mx-auto mb-3 h-[5px] w-9 rounded-full bg-line-strong" />
        <div className="grid grid-cols-4 gap-x-[7px] gap-y-2">
          {GRID.map((c, i) =>
            c ? (
              <AppTile key={i} color={c} />
            ) : (
              <motion.span
                key={i}
                className="relative z-10 grid aspect-square w-full place-items-center"
                initial={reduce ? false : { scale: 0.2, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.3, type: 'spring', stiffness: 320, damping: 16 }}
              >
                <span className="absolute -inset-1 rounded-[10px] ring-2 ring-accent/70 animate-breathe" />
                <Logo size={20} className="scale-[1.15]" />
              </motion.span>
            ),
          )}
        </div>
        <div className="mt-auto grid grid-cols-4 gap-[7px] rounded-[13px] bg-surface-3/70 p-1.5">
          {DOCK.map((c, i) => (
            <AppTile key={i} color={c} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeScreenStep({ onNext }: { onNext: () => void }) {
  const install = useInstallState();
  return (
    <StepLayout
      footer={
        <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={onNext} className="sm:min-w-[260px]">
          Continue
        </Button>
      }
    >
      <HomeScreenArt />
      <StepHeading
        title={install.installed ? 'You’re all set up' : 'Put it on your Home Screen'}
        subtitle={
          install.installed
            ? 'Ultimate R&D is installed on this device. Turn on notifications so you know when research is ready.'
            : 'As an app, Ultimate R&D opens instantly, works offline and can tell you when research is ready.'
        }
      />
      <div className="space-y-3">
        <div className="card p-5">
          <InstallGuide state={install} />
        </div>
        <NotificationCard />
      </div>
    </StepLayout>
  );
}

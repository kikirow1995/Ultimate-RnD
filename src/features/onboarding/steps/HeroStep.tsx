/** Step 1: what Ultimate R&D is, in one screen. */
import { motion } from 'motion/react';
import { ArrowRight, ChartColumn, FolderTree, SquarePlus, UsersRound, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui';
import { useIsDesktop } from '@/lib/hooks';
import { openInstallSheet, useInstallState, type InstallState } from '@/pwa/install';
import { browserName, installStartsEmpty } from '@/pwa/platform';
import { OrbitHero } from '../OrbitHero';
import { StepLayout } from '../StepLayout';
import { EASE_OUT, useCalmMotion } from '../motion';
import { HOSTED } from '@/lib/hosted';

const FEATURES: { icon: LucideIcon; title: string; body: string; tint: string }[] = [
  {
    icon: UsersRound,
    title: 'A team of Claude agents',
    body: 'They research the web in parallel, each chasing a different angle, and cite every source.',
    tint: 'var(--folder-indigo)',
  },
  {
    icon: ChartColumn,
    title: 'Interactive documents',
    body: 'Charts, calculators, timelines, quizzes and more. Not just a wall of text.',
    tint: 'var(--folder-pink)',
  },
  {
    icon: FolderTree,
    title: 'A library that tidies itself',
    body: 'Folders inside folders, as deep as you like. Claude can organise the mess for you.',
    tint: 'var(--folder-teal)',
  },
];

/** On Apple devices the installed app starts empty, so install first and set up once. */
function InstallFirst({ state }: { state: InstallState }) {
  const phone = state.platform === 'ios';
  return (
    <div className="card mx-auto mt-7 flex w-full max-w-[520px] items-center gap-3.5 p-4 text-left">
      <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-accent-soft text-accent-ink" aria-hidden>
        <SquarePlus size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14.5px] font-semibold text-fg">{phone ? 'Add it to your Home Screen first' : 'Add it to your Dock first'}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-muted">
          The app there keeps its own library, separate from {browserName(state.browser)}. Start there and you only set up once.
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={openInstallSheet} className="shrink-0">
        Show me
      </Button>
    </div>
  );
}

export function HeroStep({ onNext, onRestore }: { onNext: () => void; onRestore: () => void }) {
  const reduce = useCalmMotion();
  const install = useInstallState();
  const isDesktop = useIsDesktop();
  const rise = (delay: number) =>
    reduce ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.55, delay, ease: EASE_OUT } };

  return (
    <StepLayout
      wide
      footer={
        <>
          <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={onNext} className="sm:order-2 sm:min-w-[260px]">
            Get started
          </Button>
          <Button variant="ghost" onClick={onRestore} className="sm:order-1">
            Restore a backup
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center text-center">
        <OrbitHero size={isDesktop ? 220 : 168} />
        <motion.p {...rise(0.15)} className="mt-7 text-[12px] font-semibold tracking-[0.16em] text-accent-ink uppercase sm:mt-9">
          Welcome to Ultimate R&amp;D
        </motion.p>
        <motion.h1
          {...rise(0.22)}
          data-step-heading
          tabIndex={-1}
          className="mt-3 font-display text-[40px] leading-[1.02] font-medium tracking-[-0.03em] text-balance text-fg outline-none sm:text-[58px]"
        >
          Your personal <span className="text-gradient">research lab</span>
        </motion.h1>
        <motion.p {...rise(0.3)} className="mt-4 max-w-[480px] text-[16px] leading-relaxed text-pretty text-fg-muted sm:text-[17px]">
          Ask about anything. A team of Claude agents researches it and builds you an interactive document, filed neatly in your
          library.
        </motion.p>
        {!HOSTED && installStartsEmpty(install) && !install.installed && !install.inApp && <InstallFirst state={install} />}
      </div>

      <ul className="mt-8 grid gap-3 sm:mt-11 sm:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, body, tint }, i) => (
          <motion.li key={title} {...rise(0.4 + i * 0.08)} className="card flex gap-3.5 p-4 text-left sm:flex-col sm:gap-3 sm:p-5">
            <span className="grid size-9 shrink-0 place-items-center rounded-[11px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]" style={{ background: tint }} aria-hidden>
              <Icon size={18} strokeWidth={2.1} />
            </span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-semibold text-fg">{title}</p>
              <p className="mt-1 text-[13px] leading-snug text-fg-muted">{body}</p>
            </div>
          </motion.li>
        ))}
      </ul>
    </StepLayout>
  );
}

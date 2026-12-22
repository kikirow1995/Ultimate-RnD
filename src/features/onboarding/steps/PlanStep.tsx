/** Step 2 inside Claude: the app runs on the person's own plan, so there is nothing to set up. */
import { ArrowRight, BookOpen, Gauge, Lock, MonitorSmartphone, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui';
import { PlanCard } from '@/hosted/PlanCard';
import { StepHeading, StepLayout } from '../StepLayout';

const FACTS = [
  { icon: Gauge, title: 'Counts towards your plan', text: 'A research run uses your limits like a long chat would. If you reach them, finished work is kept.' },
  { icon: MonitorSmartphone, title: 'On all your devices', text: 'Your library is saved in your Claude account. Open this page on your phone or computer and it’s there.' },
  { icon: Lock, title: 'Only yours', text: 'Nobody else can see your documents, even if you share this page.' },
];

export function PlanStep({ onNext, onExploreSample }: { onNext: () => void; onExploreSample: () => void }) {
  return (
    <StepLayout
      footer={
        <>
          <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={onNext} className="sm:order-2 sm:min-w-[260px]">
            Continue
          </Button>
          <Button variant="ghost" icon={BookOpen} onClick={onExploreSample} className="sm:order-1">
            Explore the sample first
          </Button>
        </>
      }
    >
      <StepHeading icon={Sparkles} title="Your own Claude does the work" subtitle="There’s no key to set up and no separate bill." />
      <div className="space-y-4">
        <PlanCard />
        <ul className="card divide-y divide-line">
          {FACTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3.5 p-4 sm:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden>
                <Icon size={18} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-fg">{title}</span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-fg-muted">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </StepLayout>
  );
}

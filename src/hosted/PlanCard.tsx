/** Inside Claude: whether the app can use the viewer's own plan, in plain words, and what to do if not. */
import { Badge, Spinner } from '@/components/ui';
import { Logo } from '@/components/Brand';
import { SectionHeading } from '@/features/settings/ui';
import { usePlan, type PlanStatus } from './plan';

export const PLAN_COPY: Record<PlanStatus, { title: string; text: string; badge?: string }> = {
  checking: { title: 'Connecting to Claude…', text: 'This can take a few seconds. You can carry on in the meantime.' },
  ready: {
    title: 'Runs on your Claude plan',
    text: 'Nothing extra to pay. Research counts towards your plan’s usage limits, just like your chats. Claude asks for your permission the first time.',
    badge: 'Ready',
  },
  declined: {
    title: 'Claude needs your permission',
    text: 'You chose not to let this app use Claude. To change that, reload the page, ask for something again and choose Allow. Reading and organising work either way.',
    badge: 'Not allowed',
  },
  unavailable: {
    title: 'Claude isn’t available here',
    text: 'Open Ultimate R&D on claude.ai or in the Claude app, signed in to your own account, then reload. If your account belongs to an organisation, its owner may have switched this off.',
    badge: 'Not available',
  },
};

export function PlanCard() {
  const status = usePlan((s) => s.status);
  const webSearch = usePlan((s) => s.webSearch);
  const copy = PLAN_COPY[status];
  return (
    <div className="card relative overflow-hidden p-5 sm:p-6" role="status">
      <div className="pointer-events-none absolute -top-28 -right-20 size-72 rounded-full bg-accent-gradient opacity-[0.13] blur-3xl" aria-hidden />
      <div className="relative flex items-start gap-4">
        <Logo size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <SectionHeading className="text-[17px] font-semibold tracking-tight text-fg">{copy.title}</SectionHeading>
            {status === 'checking' ? (
              <Spinner size={15} />
            ) : (
              <Badge tone={status === 'ready' ? 'success' : 'warning'} dot>
                {copy.badge}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">{copy.text}</p>
          {status === 'ready' && !webSearch && (
            <p className="mt-2 text-[13.5px] leading-relaxed text-warning">
              Web search isn’t available on your account right now, so research relies on what Claude already knows. You can turn it on in Claude’s settings.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

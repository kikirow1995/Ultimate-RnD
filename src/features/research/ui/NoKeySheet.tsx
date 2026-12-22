import type { ReactNode } from 'react';
import { ArrowUpRight, KeyRound, ShieldCheck } from 'lucide-react';
import { Button, Sheet } from '@/components/ui';
import { Logo } from '@/components/Brand';
import { PLAN_COPY } from '@/hosted/PlanCard';
import { usePlan } from '@/hosted/plan';
import { HOSTED } from '@/lib/hosted';

const CONSOLE_KEYS_URL = 'https://platform.claude.com/keys/api-keys';

/**
 * Shown when someone tries to start research before connecting Claude. Explains the
 * API key in plain words and sends them to Settings → Claude account.
 */
export function NoKeySheet(props: { open: boolean; onClose: () => void; onConnect: () => void }) {
  return HOSTED ? <NoPlanSheet {...props} /> : <KeySheet {...props} />;
}

/** Inside Claude: why it can't be asked. */
function NoPlanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const copy = PLAN_COPY[usePlan((s) => s.status)];
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      title={copy.title}
      footer={
        <Button variant="primary" onClick={onClose} data-autofocus>
          OK
        </Button>
      }
    >
      <p className="text-[14.5px] leading-relaxed text-fg-muted">{copy.text}</p>
    </Sheet>
  );
}

function KeySheet({ open, onClose, onConnect }: { open: boolean; onClose: () => void; onConnect: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      bare
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Not now
          </Button>
          <Button variant="primary" icon={KeyRound} onClick={onConnect} data-autofocus>
            Connect Claude
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center pt-6 text-center sm:pt-8">
        <div className="relative mb-5">
          <span className="absolute -inset-5 rounded-full bg-accent-gradient opacity-20 blur-2xl" aria-hidden />
          <Logo size={56} className="relative" />
        </div>
        <h2 className="font-display text-[26px] leading-tight font-medium tracking-[-0.01em] text-fg">Connect Claude to start</h2>
        <p className="mt-2 max-w-[34ch] text-[14.5px] leading-relaxed text-fg-muted">
          Your research team runs on your own Claude API key. It takes about a minute to set up.
        </p>
      </div>
      <ol className="mt-6 flex flex-col gap-3">
        <Step n={1}>
          Create a key in the{' '}
          <a
            href={CONSOLE_KEYS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-accent-ink underline-offset-2 hover:underline"
          >
            Claude Console
            <ArrowUpRight size={14} aria-hidden />
          </a>
          . It is separate from a claude.ai subscription and billed by usage.
        </Step>
        <Step n={2}>Paste it in Settings → Claude account. We check it straight away.</Step>
        <Step n={3}>Come back here. Your topic will be waiting.</Step>
      </ol>
      <p className="mt-5 flex items-start gap-2 rounded-2xl bg-surface-2 px-3.5 py-3 text-[13px] leading-snug text-fg-subtle">
        <ShieldCheck size={16} className="mt-px shrink-0 text-success" aria-hidden />
        Your key stays on this device and is only ever sent to Claude.
      </p>
    </Sheet>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-[14px] leading-relaxed text-fg-muted">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-ink tabular">{n}</span>
      <span className="min-w-0 pt-0.5">{children}</span>
    </li>
  );
}

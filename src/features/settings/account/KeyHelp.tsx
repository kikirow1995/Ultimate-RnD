/** Plain-English help for getting a Claude API key, plus the privacy promise. */
import { ChevronRight, ExternalLink, Gift, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isSharedPagesAddress } from '@/pwa/platform';

export const CONSOLE_URL = 'https://platform.claude.com';
export const API_KEYS_URL = 'https://platform.claude.com/keys/api-keys';

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Sign in to the Claude Console',
    body: 'Go to platform.claude.com and sign in or create an account. It’s separate from a claude.ai chat subscription.',
  },
  {
    title: 'Add credit',
    body: 'Under Billing, add credit or a payment method. API usage is billed to your Console organisation.',
  },
  {
    title: 'Create a key',
    body: 'Open API keys and choose Create key. A name like “Ultimate R&D” helps you recognise it later.',
  },
  {
    title: 'Paste it here',
    body: 'Copy the key straight away (the Console shows it only once) and paste it into the field above.',
  },
];

function ExternalButton({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-9 items-center gap-1.5 rounded-[11px] border border-line bg-surface-2 px-3 text-[13px] font-medium text-fg transition-colors hover:bg-surface-3"
    >
      {children}
      <ExternalLink size={14} aria-hidden className="text-fg-subtle" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** Numbered steps to create a key, in a card that can collapse. */
export function HowToGetKey({ defaultOpen = false, className }: { defaultOpen?: boolean; className?: string }) {
  return (
    <details className={cn('group card overflow-hidden', className)} open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 select-none sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-semibold text-fg">How to get an API key</span>
          <span className="mt-0.5 block text-[13px] text-fg-subtle">Takes about two minutes in the Claude Console.</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-fg-subtle transition-transform duration-200 group-open:rotate-90" aria-hidden />
      </summary>
      <div className="border-t border-line px-4 pt-4 pb-5 sm:px-5">
        <ol className="flex flex-col gap-4">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-3.5">
              <span
                className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent-ink tabular"
                aria-hidden
              >
                {i + 1}
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="text-[14px] font-semibold text-fg">{step.title}</p>
                <p className="mt-0.5 text-[13.5px] leading-relaxed text-fg-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex flex-wrap gap-2">
          <ExternalButton href={API_KEYS_URL}>Open API keys</ExternalButton>
          <ExternalButton href={CONSOLE_URL}>Claude Console</ExternalButton>
        </div>
        <p className="mt-4 flex gap-2.5 rounded-xl bg-surface-2 px-3.5 py-3 text-[13px] leading-relaxed text-fg-muted">
          <Gift size={16} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
          <span>Some Claude plans include monthly API credits. You can claim them in claude.ai under Settings → Billing.</span>
        </p>
      </div>
    </details>
  );
}

/** The privacy promise: the key never leaves this device except to Anthropic. */
export function PrivacyNote({ className }: { className?: string }) {
  const shared = isSharedPagesAddress(location.hostname);
  return (
    <div className={cn('flex gap-3.5 rounded-[20px] border border-line bg-surface/60 px-4 py-4 sm:px-5', className)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-success-soft text-success" aria-hidden>
        <Lock size={17} strokeWidth={2.1} />
      </span>
      <div className="min-w-0 text-[13.5px] leading-relaxed text-fg-muted">
        <p className="font-semibold text-fg">Your key stays on this device</p>
        <p className="mt-0.5">
          It’s kept only in this browser, never in backups or exports. Requests go straight from this device to Anthropic, with no
          server in between. Anyone who can use this browser can use the key, so set a spending limit for it in the Console.
        </p>
        {shared && (
          <p className="mt-2">
            <span className="font-medium text-fg">{location.hostname}</span> is one address for all the GitHub Pages sites of the same
            account, and each of them could read what’s stored here. Use this copy only if you trust them all.
          </p>
        )}
      </div>
    </div>
  );
}

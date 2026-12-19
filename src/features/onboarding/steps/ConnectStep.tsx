/** Step 2: paste a Claude API key, or skip and look at the sample document first. */
import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, BookOpen, Check, KeyRound } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { useIsDesktop } from '@/lib/hooks';
import { maskKey, useApiKey } from '@/stores/apiKey';
import { useSettings } from '@/stores/settings';
import { ApiKeyForm } from '@/features/settings/account/ApiKeyForm';
import { HowToGetKey, PrivacyNote } from '@/features/settings/account/KeyHelp';
import { formatCostRange } from '@/features/settings/format';
import { DEPTH_NOUN, estimateFor } from '@/features/settings/research/team';
import { StepHeading, StepLayout } from '../StepLayout';
import { EASE_OUT, useCalmMotion } from '../motion';

function ConnectedPanel({ onReplace }: { onReplace: () => void }) {
  const key = useApiKey();
  const models = useSettings((s) => s.liveModels.length);
  const reduce = useCalmMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4, ease: EASE_OUT }}
      className="card relative overflow-hidden p-5 text-center sm:p-6"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklab,var(--success)_22%,transparent),transparent)]" aria-hidden />
      <span className="relative mx-auto grid size-12 place-items-center rounded-full bg-success text-white shadow-[0_8px_24px_-8px_var(--success)]" aria-hidden>
        <Check size={24} strokeWidth={2.6} />
      </span>
      <p className="relative mt-3.5 text-[17px] font-semibold text-fg">Connected to Claude</p>
      <p className="relative mt-1 font-mono text-[13px] text-fg-muted">{maskKey(key)}</p>
      <div className="relative mt-3 flex flex-wrap justify-center gap-1.5">
        {models > 0 ? (
          <Badge tone="success" dot>
            {models === 1 ? '1 model available' : `${models} models available`}
          </Badge>
        ) : (
          <Badge>Models not checked yet</Badge>
        )}
      </div>
      <Button variant="ghost" size="sm" onClick={onReplace} className="relative mt-3">
        Use a different key
      </Button>
    </motion.div>
  );
}

export function ConnectStep({ onNext, onExploreSample }: { onNext: () => void; onExploreSample: () => void }) {
  const key = useApiKey();
  const defaults = useSettings((s) => s.defaults);
  const isDesktop = useIsDesktop();
  const [replacing, setReplacing] = useState(false);
  const connected = Boolean(key) && !replacing;
  const cost = formatCostRange(estimateFor(defaults));

  return (
    <StepLayout
      footer={
        connected ? (
          <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={onNext} className="sm:min-w-[260px]">
            Continue
          </Button>
        ) : (
          <>
            <Button variant="secondary" size="lg" icon={BookOpen} onClick={onExploreSample} className="max-sm:px-4 max-sm:text-[14px] sm:order-2">
              Skip for now — explore the sample first
            </Button>
            <Button variant="ghost" size="md" onClick={onNext} className="sm:order-1">
              Continue without a key
            </Button>
          </>
        )
      }
    >
      <StepHeading
        icon={KeyRound}
        title="Connect Claude"
        subtitle={
          <>
            Research runs on an API key from the Claude Console (platform.claude.com). You pay for what you use with credits there,
            separately from any claude.ai subscription.{' '}
            {DEPTH_NOUN[defaults.depth].replace(/^a /, 'A ')} costs about <span className="font-semibold whitespace-nowrap text-fg">{cost}</span>.
          </>
        }
      />

      <div className="space-y-4">
        {connected ? (
          <ConnectedPanel onReplace={() => setReplacing(true)} />
        ) : (
          <div className="card p-4 sm:p-5">
            <ApiKeyForm showRemember autoFocus={isDesktop} onConnected={() => setReplacing(false)} />
            {replacing && (
              <Button variant="ghost" size="sm" fullWidth onClick={() => setReplacing(false)} className="mt-2">
                Keep the current key
              </Button>
            )}
          </div>
        )}
        {!connected && <HowToGetKey defaultOpen={!key} />}
        <PrivacyNote />
      </div>
    </StepLayout>
  );
}

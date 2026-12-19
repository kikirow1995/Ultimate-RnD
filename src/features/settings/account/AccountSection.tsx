/** Settings → Claude account: connection status, the key, the models it unlocks, and help. */
import { useState } from 'react';
import { Clock, Cpu, HardDrive, KeyRound, RefreshCw, Timer, Trash2 } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { Logo } from '@/components/Brand';
import { describeError, refreshLiveModels } from '@/ai/client';
import { clearApiKey, getApiKey, maskKey, setApiKey, useApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { confirmDialog, toast } from '@/stores/ui';
import { timeAgo } from '@/lib/utils';
import { SectionHeading, SettingsGroup, SettingsRow, SwitchRow } from '../ui';
import { ApiKeyForm } from './ApiKeyForm';
import { HowToGetKey, PrivacyNote } from './KeyHelp';
import { ModelList } from './ModelList';

function ConnectedCard({ apiKey }: { apiKey: string }) {
  const liveCount = useSettings((s) => s.liveModels.length);
  const checkedAt = useSettings((s) => s.liveModelsAt);
  const remember = useSettings((s) => s.rememberKey);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const models = await refreshLiveModels();
      toast(
        models.length
          ? { tone: 'success', title: 'Models updated', description: `${models.length} models are available on your key.` }
          : { tone: 'warning', title: 'No models found', description: 'Your key didn’t list any models. Check it in the Claude Console.' },
      );
    } catch (err) {
      const e = describeError(err);
      toast({ tone: 'danger', title: e.title, description: e.message });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="card relative overflow-hidden p-5 sm:p-6">
      <div className="pointer-events-none absolute -top-28 -right-20 size-72 rounded-full bg-accent-gradient opacity-[0.13] blur-3xl" aria-hidden />
      <div className="relative flex items-start gap-4">
        <Logo size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <SectionHeading className="text-[17px] font-semibold tracking-tight text-fg">Connected to Claude</SectionHeading>
            <Badge tone="success" dot>
              Active
            </Badge>
          </div>
          <p className="mt-1 font-mono text-[13px] text-fg-muted" aria-label="Saved key, masked">
            {maskKey(apiKey)}
          </p>
        </div>
      </div>
      <div className="relative mt-4 flex flex-wrap gap-2">
        <Badge icon={Cpu}>{checkedAt ? `${liveCount} ${liveCount === 1 ? 'model' : 'models'} available` : 'Models not checked yet'}</Badge>
        {checkedAt > 0 && <Badge icon={Clock}>Checked {timeAgo(checkedAt)}</Badge>}
        <Badge icon={remember ? HardDrive : Timer}>{remember ? 'Saved on this device' : 'Until you close the app'}</Badge>
      </div>
      <div className="relative mt-5 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={RefreshCw} loading={refreshing} onClick={refresh}>
          {checkedAt ? 'Refresh models' : 'Check models'}
        </Button>
      </div>
    </div>
  );
}

function NotConnectedCard() {
  return (
    <div className="card flex items-start gap-4 p-5 sm:p-6">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-line bg-surface-2 text-fg-subtle" aria-hidden>
        <KeyRound size={22} strokeWidth={1.9} />
      </span>
      <div className="min-w-0">
        <SectionHeading className="text-[17px] font-semibold tracking-tight text-fg">Not connected</SectionHeading>
        <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">
          Add a Claude API key to start researching. Until then you can still read, organise and explore the sample document.
        </p>
      </div>
    </div>
  );
}

function KeyManagement() {
  const remember = useSettings((s) => s.rememberKey);
  const [replacing, setReplacing] = useState(false);

  const setRemember = (v: boolean) => {
    getSettings().set({ rememberKey: v });
    setApiKey(getApiKey(), v);
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: 'Remove your API key?',
      message: 'Research and other AI features stop working until you add a key again. Your documents stay on this device.',
      confirmLabel: 'Remove key',
      danger: true,
    });
    if (!ok) return;
    clearApiKey();
    getSettings().set({ liveModels: [], liveModelsAt: 0 });
    toast({ title: 'API key removed', description: 'Add a key any time to start researching again.' });
  };

  return (
    <SettingsGroup title="Your key">
      <SwitchRow
        label="Remember on this device"
        description="Keep the key after you close the app. Turn this off on a shared computer."
        checked={remember}
        onChange={setRemember}
      />
      <SettingsRow label="Use a different key" description="Replace the saved key with a new one.">
        <Button size="sm" variant="secondary" onClick={() => setReplacing((v) => !v)} aria-expanded={replacing}>
          {replacing ? 'Cancel' : 'Replace'}
        </Button>
      </SettingsRow>
      {replacing && (
        <div className="px-4 py-4 sm:px-5">
          <ApiKeyForm autoFocus onConnected={() => setReplacing(false)} />
        </div>
      )}
      <SettingsRow label="Remove key" description="Forget the key on this device.">
        <Button size="sm" variant="danger" icon={Trash2} onClick={remove}>
          Remove
        </Button>
      </SettingsRow>
    </SettingsGroup>
  );
}

export function AccountSection() {
  const apiKey = useApiKey();
  const connected = !!apiKey;

  return (
    <div className="flex flex-col gap-7">
      {connected ? <ConnectedCard apiKey={apiKey} /> : <NotConnectedCard />}
      {connected ? (
        <KeyManagement />
      ) : (
        <SettingsGroup title="Add your API key">
          <div className="px-4 py-4 sm:px-5">
            <ApiKeyForm showRemember />
          </div>
        </SettingsGroup>
      )}
      <HowToGetKey defaultOpen={!connected} />
      <ModelList connected={connected} />
      <PrivacyNote />
    </div>
  );
}

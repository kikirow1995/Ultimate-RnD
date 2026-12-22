/** Settings → Data: backup, restore and import (the data module), the sample document and resets. */
import { lazy, Suspense, useState } from 'react';
import { BookOpenCheck, RotateCcw } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { go, paths } from '@/app/paths';
import { getSettings } from '@/stores/settings';
import { confirmDialog, toast } from '@/stores/ui';
import { openOrAddSample } from '../sample';
import { SettingsGroup, SettingsRow } from '../ui';
import { HOSTED } from '@/lib/hosted';

const DataSection = lazy(() => import('@/features/data/DataSection').then((m) => ({ default: m.DataSection })));
const DataDangerZone = lazy(() => import('@/features/data/DataSection').then((m) => ({ default: m.DataDangerZone })));

function SampleRow() {
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const { doc, created } = await openOrAddSample();
      toast({
        tone: created ? 'success' : 'neutral',
        title: created ? 'Sample added to your library' : 'The sample is already in your library',
        description: created ? 'You’ll find it in the Samples folder.' : undefined,
        action: { label: 'Open', onClick: () => go(paths.doc(doc.id)) },
      });
    } catch {
      toast({ tone: 'danger', title: 'Couldn’t add the sample', description: 'Your device’s storage may be full or unavailable. Try again.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsRow
      icon={BookOpenCheck}
      label="Add the sample document"
      description={`A finished report on compound interest, with charts, a calculator and a quiz. See what research produces without ${HOSTED ? 'using your plan' : 'spending credit'}.`}
    >
      <Button size="sm" variant="secondary" loading={busy} onClick={add}>
        Add sample
      </Button>
    </SettingsRow>
  );
}

function ResetRow() {
  const reset = async () => {
    const ok = await confirmDialog({
      title: 'Reset settings?',
      message: HOSTED
        ? 'Theme, research defaults and other preferences go back to how they started. Your saved templates and documents are kept.'
        : 'Theme, research defaults, budget and other preferences go back to how they started. Your API key, saved templates, documents and usage history are kept.',
      confirmLabel: 'Reset settings',
      danger: true,
    });
    if (!ok) return;
    const { rememberKey, liveModels, liveModelsAt, templates } = getSettings();
    getSettings().reset();
    // The key's storage choice and its model list describe the account, not preferences; saved templates are the user's work.
    getSettings().set({ rememberKey, liveModels, liveModelsAt, templates });
    toast({ tone: 'success', title: 'Settings reset', description: 'Everything is back to the defaults.' });
  };
  return (
    <SettingsRow icon={RotateCcw} label="Reset settings to defaults" description={HOSTED ? 'Your saved templates and documents are kept.' : 'Your key, saved templates, documents and usage history are kept.'}>
      <Button size="sm" variant="danger" onClick={reset}>
        Reset
      </Button>
    </SettingsRow>
  );
}

export function DataSettings() {
  return (
    <div className="flex flex-col gap-7">
      <ErrorBoundary inline>
        <Suspense fallback={<Skeleton className="h-48 rounded-[20px]" />}>
          <DataSection dangerZone={false} />
        </Suspense>
      </ErrorBoundary>
      <SettingsGroup title="Sample">
        <SampleRow />
      </SettingsGroup>
      <SettingsGroup title="Reset">
        <ResetRow />
      </SettingsGroup>
      {/* The irreversible action comes last on the page. */}
      <ErrorBoundary inline>
        <Suspense fallback={null}>
          <DataDangerZone />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

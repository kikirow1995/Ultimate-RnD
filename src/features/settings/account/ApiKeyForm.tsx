/**
 * Paste, check and save a Claude API key. Used in Settings → Claude account and in onboarding.
 * "Test & save" lists the key's models (testApiKey); the key is saved only when that works,
 * unless the problem was the connection, in which case it can be saved anyway.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ClipboardPaste, Eye, EyeOff, TriangleAlert, WifiOff } from 'lucide-react';
import { Button, IconButton, Input, Switch } from '@/components/ui';
import { describeError, testApiKey, type ApiErrorKind, type FriendlyError } from '@/ai/client';
import type { LiveModel } from '@/lib/models';
import { useOnline } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { setApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { Note } from '../ui';
import { cleanApiKey, keyIssue } from './keyCheck';

type Status = { kind: 'idle' } | { kind: 'testing' } | { kind: 'error'; error: FriendlyError; key: string };

/** Errors that say nothing about the key itself, so saving it anyway is reasonable. */
const SAVE_ANYWAY_KINDS: ApiErrorKind[] = ['network', 'timeout', 'server', 'overloaded', 'rate_limit', 'billing', 'unknown'];

function modelsLabel(n: number): string {
  return n === 1 ? '1 model is available on your key.' : `${n} models are available on your key.`;
}

export function ApiKeyForm({
  onConnected,
  showRemember = false,
  autoFocus = false,
  submitLabel = 'Test & save',
  className,
}: {
  /** Called after the key is saved (models is empty when it was saved without a check). */
  onConnected?: (models: LiveModel[]) => void;
  /** Include the "Remember on this device" switch. */
  showRemember?: boolean;
  autoFocus?: boolean;
  submitLabel?: string;
  className?: string;
}) {
  const id = useId();
  const online = useOnline();
  const rememberKey = useSettings((s) => s.rememberKey);
  const [value, setValue] = useState('');
  const [reveal, setReveal] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const issue = keyIssue(value);
  const testing = status.kind === 'testing';
  const canPaste = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

  const save = (key: string, models: LiveModel[] | null) => {
    setApiKey(key, getSettings().rememberKey);
    if (models) getSettings().set({ liveModels: models, liveModelsAt: Date.now() });
    setValue('');
    setReveal(false);
    setStatus({ kind: 'idle' });
    toast(
      models
        ? { tone: 'success', title: 'Connected to Claude', description: modelsLabel(models.length) }
        : { tone: 'success', title: 'Key saved', description: 'It hasn’t been checked yet. Check it any time in Settings → Claude account.' },
    );
    onConnected?.(models ?? []);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const key = cleanApiKey(value);
    if (!key || testing) return;
    if (!online) {
      save(key, null);
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStatus({ kind: 'testing' });
    let result: Awaited<ReturnType<typeof testApiKey>>;
    try {
      result = await testApiKey(key, ctrl.signal);
    } catch (err) {
      result = { ok: false, error: describeError(err) };
    }
    if (ctrl.signal.aborted) return;
    if (result.ok) save(key, result.models);
    else setStatus({ kind: 'error', error: result.error, key });
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setValue(cleanApiKey(text));
        setStatus({ kind: 'idle' });
      }
    } catch {
      // Clipboard access was refused: let the person paste by hand.
    }
    inputRef.current?.focus();
  };

  const trailing = value ? (
    <IconButton
      icon={reveal ? EyeOff : Eye}
      label={reveal ? 'Hide key' : 'Show key'}
      size="sm"
      onClick={() => setReveal((r) => !r)}
      aria-pressed={reveal}
    />
  ) : canPaste ? (
    <Button size="xs" variant="soft" icon={ClipboardPaste} onClick={paste} className="mr-0.5">
      Paste
    </Button>
  ) : undefined;

  const hintId = `${id}-hint`;
  const describedBy = issue || status.kind === 'error' ? hintId : undefined;

  return (
    <form onSubmit={submit} className={cn('flex flex-col gap-3', className)} noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-[13px] font-medium text-fg-muted">
          API key
        </label>
        <Input
          ref={inputRef}
          id={id}
          name="claude-api-key"
          type={reveal ? 'text' : 'password'}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (status.kind === 'error') setStatus({ kind: 'idle' });
          }}
          placeholder="sk-ant-api03-…"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          data-1p-ignore
          data-lpignore="true"
          autoFocus={autoFocus}
          disabled={testing}
          aria-invalid={issue?.tone === 'danger' || status.kind === 'error' ? true : undefined}
          aria-describedby={describedBy}
          trailing={trailing}
          className={cn('font-mono text-[14px] tracking-tight', !value && canPaste && 'pr-24!')}
        />
      </div>

      <div id={hintId} aria-live="polite" className="empty:hidden">
        {issue && status.kind !== 'error' && (
          <p className={cn('flex items-start gap-1.5 text-[12.5px] leading-snug', issue.tone === 'danger' ? 'text-danger' : 'text-warning')}>
            <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
            {issue.message}
          </p>
        )}
        {status.kind === 'error' && (
          <Note icon={TriangleAlert} tone="danger" title={status.error.title} role="alert">
            <p>{status.error.message}</p>
            {SAVE_ANYWAY_KINDS.includes(status.error.kind) && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Button size="xs" variant="secondary" onClick={() => void submit()}>
                  Try again
                </Button>
                <Button size="xs" variant="ghost" onClick={() => save(status.key, null)}>
                  Save without checking
                </Button>
              </div>
            )}
          </Note>
        )}
      </div>

      {!online && (
        <Note icon={WifiOff} tone="warning">
          You’re offline. The key will be saved now and checked when you refresh your models.
        </Note>
      )}

      {showRemember && (
        <Switch
          label="Remember on this device"
          description="Keep the key after you close the app. Turn this off on a shared computer."
          checked={rememberKey}
          onChange={(v) => getSettings().set({ rememberKey: v })}
          className="py-1"
        />
      )}

      <Button type="submit" variant="primary" fullWidth loading={testing} disabled={!value.trim()}>
        {testing ? 'Checking your key…' : online ? submitLabel : 'Save key'}
      </Button>
    </form>
  );
}

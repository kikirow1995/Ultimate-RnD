/**
 * "Notify when research finishes": a switch that asks for permission when turned on and
 * explains blocked or unsupported states (iPhone needs the installed app).
 */
import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Check } from 'lucide-react';
import { Button } from '@/components/ui';
import { notificationPermission, notify, requestNotificationPermission } from '@/pwa/system';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import { cn, isIOS, isStandalone } from '@/lib/utils';
import { SettingsRow, SwitchRow } from '../ui';

type Permission = NotificationPermission | 'unsupported';

/** Current notification permission, refreshed when the person returns from browser settings. */
function useNotificationPermission(): [Permission, (p: Permission) => void] {
  const [perm, setPerm] = useState<Permission>(notificationPermission);
  useEffect(() => {
    const update = () => setPerm(notificationPermission());
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    let status: PermissionStatus | null = null;
    navigator.permissions
      ?.query({ name: 'notifications' })
      .then((s) => {
        status = s;
        s.onchange = update;
      })
      .catch(() => {});
    return () => {
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
      if (status) status.onchange = null;
    };
  }, []);
  return [perm, setPerm];
}

export function useNotificationControl() {
  const enabled = useSettings((s) => s.notifyOnComplete);
  const set = useSettings((s) => s.set);
  const [perm, setPerm] = useNotificationPermission();
  const [asking, setAsking] = useState(false);

  const unsupported = perm === 'unsupported';
  const blocked = perm === 'denied';
  const needsInstall = unsupported && isIOS() && !isStandalone();
  const checked = enabled && perm === 'granted';

  const description = needsInstall
    ? 'On iPhone and iPad, notifications work once Ultimate R&D is on your Home Screen.'
    : unsupported
      ? 'This browser can’t show notifications.'
      : blocked
        ? 'Notifications are blocked for this site. Allow them in your browser’s site settings, then come back.'
        : isIOS()
          ? 'Get a notification when research finishes. On iPhone and iPad, keep the app open until then.'
          : 'Get a notification when research finishes while the app is in the background.';

  const toggle = async (on: boolean) => {
    if (!on || perm === 'granted') {
      set({ notifyOnComplete: on });
      return;
    }
    setAsking(true);
    const result = await requestNotificationPermission();
    setAsking(false);
    setPerm(result);
    set({ notifyOnComplete: result === 'granted' });
    if (result === 'granted') {
      toast({ tone: 'success', title: 'Notifications are on', description: 'We’ll let you know when research finishes.' });
    } else if (result === 'denied') {
      toast({ tone: 'warning', title: 'Notifications are blocked', description: 'You can allow them later in your browser’s site settings.' });
    }
  };

  const sendTest = () =>
    void notify({
      title: 'Notifications are working',
      body: 'You’ll hear from Ultimate R&D when research finishes.',
      tag: 'urnd-test',
      force: true,
    });

  return { checked, disabled: unsupported || blocked || asking, asking, blocked, unsupported, description, toggle, sendTest };
}

/** Switch row (plus a test action when on) for Settings → Research defaults. */
export function NotificationRows() {
  const n = useNotificationControl();
  return (
    <>
      <SwitchRow
        label="Notify when research finishes"
        description={n.description}
        checked={n.checked}
        onChange={(v) => void n.toggle(v)}
        disabled={n.disabled}
      />
      {n.checked && (
        <SettingsRow label="Test notification" description="Send one now to check how it looks.">
          <Button size="sm" variant="secondary" icon={BellRing} onClick={n.sendTest}>
            Send test
          </Button>
        </SettingsRow>
      )}
    </>
  );
}

/** A standalone opt-in card (onboarding). */
export function NotificationCard({ className }: { className?: string }) {
  const n = useNotificationControl();
  const Icon = n.checked ? BellRing : n.disabled && !n.asking ? BellOff : Bell;
  return (
    <div className={cn('card flex flex-col gap-4 p-5 sm:flex-row sm:items-center', className)}>
      <div className="flex min-w-0 flex-1 gap-3.5">
        <span
          className={cn(
            'grid size-10 shrink-0 place-items-center rounded-xl',
            n.checked ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-ink',
          )}
          aria-hidden
        >
          <Icon size={19} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-fg">Know when research is ready</p>
          <p className="mt-0.5 text-[13.5px] leading-snug text-fg-muted">{n.description}</p>
        </div>
      </div>
      {n.checked ? (
        <span className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-full bg-success-soft px-3.5 text-[13px] font-semibold text-success sm:self-center">
          <Check size={15} strokeWidth={2.6} aria-hidden />
          Notifications on
        </span>
      ) : !n.disabled || n.asking ? (
        <Button size="sm" variant="primary" icon={Bell} loading={n.asking} onClick={() => void n.toggle(true)} className="self-start sm:self-center">
          Turn on
        </Button>
      ) : null}
    </div>
  );
}

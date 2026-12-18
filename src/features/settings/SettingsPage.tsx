// STUB — to be replaced by the settings/onboarding agent (E2). Keep the export name and props.
import { StubPage } from '@/components/StubPage';
import type { SettingsSection } from '@/app/paths';

export function SettingsPage({ section }: { section?: SettingsSection }) {
  return <StubPage title="Settings" note={section} />;
}

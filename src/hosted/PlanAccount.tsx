/** Settings → Your Claude plan, in the version of the app that runs inside Claude. */
import { Gauge, Lock, Users } from 'lucide-react';
import { SettingsGroup, SettingsRow } from '@/features/settings/ui';
import { ModelList } from '@/features/settings/account/ModelList';
import { PlanCard } from './PlanCard';

export function PlanAccount() {
  return (
    <div className="flex flex-col gap-7">
      <PlanCard />
      <SettingsGroup title="Good to know">
        <SettingsRow
          icon={Gauge}
          label="It uses your plan’s limits"
          description="A standard report asks Claude about ten times. If you reach your limit, finished work is kept and you can resume later. Claude’s own settings show how much you have left."
        />
        <SettingsRow icon={Users} label="Two agents work at a time" description="Claude allows about two requests at once from here, so bigger teams take turns." />
        <SettingsRow icon={Lock} label="Only you can see your library" description="It’s kept privately in your Claude account. Anyone you share this page with starts with an empty library and uses their own plan." />
      </SettingsGroup>
      <ModelList connected />
    </div>
  );
}

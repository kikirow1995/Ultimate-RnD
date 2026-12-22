/** Templates the user saved from the composer. They are kept with the settings, so backups carry them. */
import { getSettings } from '@/stores/settings';
import type { ID, SavedTemplate } from '@/types';
import { uid } from './utils';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const templateNamed = (name: string): SavedTemplate | undefined => getSettings().templates.find((t) => same(t.name, name));

/** Save a set-up. One with the same name is replaced, which is how a template is changed. */
export function saveTemplate(setup: Omit<SavedTemplate, 'id'>): { template: SavedTemplate; replaced: boolean } {
  const { templates, set } = getSettings();
  const old = templateNamed(setup.name);
  const template = { ...setup, id: old?.id ?? uid('tpl_') };
  set({ templates: old ? templates.map((t) => (t.id === old.id ? template : t)) : [template, ...templates] });
  return { template, replaced: !!old };
}

/** False when another template has that name already: saving under it could then change the wrong one. */
export function renameTemplate(id: ID, name: string): boolean {
  const { templates, set } = getSettings();
  if (templates.some((t) => t.id !== id && same(t.name, name))) return false;
  set({ templates: templates.map((t) => (t.id === id ? { ...t, name } : t)) });
  return true;
}

/** Delete one; calling the result puts it back where it was. */
export function deleteTemplate(id: ID): () => void {
  const { templates, set } = getSettings();
  const at = templates.findIndex((t) => t.id === id);
  if (at < 0) return () => {};
  const [gone] = templates.slice(at, at + 1);
  set({ templates: templates.filter((t) => t.id !== id) });
  return () => {
    const now = getSettings().templates;
    if (!now.some((t) => t.id === id)) getSettings().set({ templates: [...now.slice(0, at), gone, ...now.slice(at)] });
  };
}

/** Add the ones this device doesn't have yet (from a backup). */
export function addTemplates(incoming: SavedTemplate[]): void {
  const { templates, set } = getSettings();
  const known = new Set(templates.map((t) => t.id));
  const fresh = incoming.filter((t) => !known.has(t.id));
  if (fresh.length) set({ templates: [...templates, ...fresh] });
}

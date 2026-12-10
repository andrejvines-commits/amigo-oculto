export interface SavedGroup {
  code: string;
  adminToken: string;
  name: string;
  savedAt: number;
}

const HISTORY_KEY = 'amigo-oculto-group-history-v1';

export function getSavedGroups(): SavedGroup[] {
  try {
    const value = localStorage.getItem(HISTORY_KEY);
    if (!value) return [];
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedGroup =>
      typeof item === 'object' && item !== null &&
      typeof (item as SavedGroup).code === 'string' &&
      typeof (item as SavedGroup).adminToken === 'string' &&
      typeof (item as SavedGroup).name === 'string',
    ).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function saveGroup(group: Pick<SavedGroup, 'code' | 'adminToken' | 'name'>): void {
  const groups = getSavedGroups().filter((item) => item.code !== group.code);
  groups.unshift({ ...group, savedAt: Date.now() });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(groups.slice(0, 50)));
}

export function forgetGroup(code: string): void {
  const groups = getSavedGroups().filter((item) => item.code !== code);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(groups));
}

import { SETTINGS_KEY } from '../core/limits';
import { SettingsSchema, validate } from '../core/schema';
import type { Settings } from '../core/types';

export const DEFAULT_SETTINGS: Settings = validate(SettingsSchema, {}) as Settings;

/**
 * Tolkar sparade inställningar. Trasiga eller manipulerade värden ger
 * standardinställningarna – där är demoläget valt och ingenting lämnar datorn.
 */
export function parseSettings(raw: unknown): Settings {
  return validate(SettingsSchema, raw ?? {}) ?? DEFAULT_SETTINGS;
}

export async function loadSettings(): Promise<Settings> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    return parseSettings(stored[SETTINGS_KEY]);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  const valid = validate(SettingsSchema, settings);
  if (!valid) throw new Error('ogiltiga inställningar');
  await chrome.storage.local.set({ [SETTINGS_KEY]: valid });
}

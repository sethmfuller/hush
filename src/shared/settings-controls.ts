import { SETTINGS_KEY, loadSettings, saveSettings, type Settings } from './settings';

// The full window has all of these controls and the popup only the switch, under the same element IDs.

type Keys<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

const CHECKS: [id: string, key: Keys<boolean>][] = [
  ['enabled', 'enabled'],
];

const ms = (v: number): string => `${Math.round(v * 1000)} ms`;
const ALL_SLIDERS: [id: string, key: Keys<number>, format: (v: number) => string][] = [
  ['delay', 'delaySec', (v) => `${v.toFixed(1)} s`],
  ['pad', 'padSec', ms],
  ['margin', 'subMarginSec', ms],
];

const input = (id: string): HTMLInputElement => document.getElementById(id) as HTMLInputElement;

/** Wires the controls to storage and keeps them current if the other page changes a setting. */
export async function bindSettingsControls(onSettings?: (s: Settings) => void): Promise<void> {
  const sliders = ALL_SLIDERS.filter(([id]) => document.getElementById(id));
  const showValue = (id: string, format: (v: number) => string): void => {
    document.getElementById(`${id}Val`)!.textContent = format(Number(input(id).value));
  };
  const show = (s: Settings): void => {
    for (const [id, key] of CHECKS) input(id).checked = s[key];
    for (const [id, key, format] of sliders) {
      input(id).value = String(s[key]);
      showValue(id, format);
    }
    onSettings?.(s);
  };

  for (const [id, key] of CHECKS) {
    input(id).addEventListener('change', () => void saveSettings({ [key]: input(id).checked }));
  }
  for (const [id, key, format] of sliders) {
    input(id).addEventListener('input', () => showValue(id, format));
    input(id).addEventListener('change', () => void saveSettings({ [key]: Number(input(id).value) }));
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) void loadSettings().then(show);
  });
  show(await loadSettings());
}

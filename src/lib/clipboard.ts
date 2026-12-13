import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";

import { useStore } from "@/stores/app-store";

let clearTimer: ReturnType<typeof setTimeout> | undefined;

/** Copy with `navigator.clipboard` fallback, then schedule the configured auto-clear. */
export async function copyText(text: string): Promise<void> {
  try {
    await writeText(text);
  } catch {
    await navigator.clipboard.writeText(text);
  }
  const autoClearSec = useStore.getState().settings.clipboardAutoClear;
  if (autoClearSec <= 0) return;
  clearTimeout(clearTimer);
  clearTimer = setTimeout(async () => {
    try {
      if ((await readText()) === text) await writeText("");
    } catch {
      // Clipboard already changed or unavailable; nothing to clear.
    }
  }, autoClearSec * 1000);
}

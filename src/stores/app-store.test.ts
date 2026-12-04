import { describe, expect, it } from "bun:test";

// Mock localStorage before store import
const storage: Record<string, string> = {};
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key: string) => storage[key] ?? null,
    setItem: (key: string, value: string) => {
      storage[key] = value;
    },
    removeItem: (key: string) => {
      delete storage[key];
    },
    clear: () => {
      for (const key of Object.keys(storage)) delete storage[key];
    },
    key: () => null,
    length: 0,
  },
  writable: true,
});

const { useStore } = await import("./app-store");

describe("app-store", () => {
  it("has correct initial state", () => {
    const state = useStore.getState();
    expect(state.workspaces).toEqual([]);
    expect(state.accounts).toEqual([]);
    expect(state.searchQuery).toBe("");
    expect(state.settings.theme).toBe("system");
    expect(state.settings.clipboardAutoClear).toBe(30);
    expect(state.settings.locale).toBe("en");
  });

  it("fills new setting keys from defaults and drops invalid values when persisted state is older", async () => {
    // Unknown theme/locale must fall back to defaults (current state before
    // first hydration) instead of crashing IntlProvider
    storage["lightauth-store"] = JSON.stringify({
      state: { activeWorkspaceId: null, settings: { theme: "solarized", locale: "fr" } },
      version: 0,
    });
    await useStore.persist.rehydrate();
    expect(useStore.getState().settings).toEqual({
      theme: "system",
      locale: "en",
      clipboardAutoClear: 30,
    });

    // Simulate a user upgrading from a version without `locale` (with a
    // since-removed key): valid values survive, missing keys get defaults
    storage["lightauth-store"] = JSON.stringify({
      state: {
        activeWorkspaceId: null,
        settings: { theme: "dark", clipboardAutoClear: 15, autoUpdate: true },
      },
      version: 0,
    });
    await useStore.persist.rehydrate();
    expect(useStore.getState().settings).toEqual({
      theme: "dark",
      locale: "en",
      clipboardAutoClear: 15,
    });
    await useStore.getState().resetSettings();
  });

  it("ignores corrupt persisted entries and stale ephemeral top-level flags", () => {
    const merge = useStore.persist.getOptions().merge!;
    const corrupt = "not-an-object" as unknown as Parameters<typeof merge>[0];
    expect(merge(corrupt, useStore.getState()).settings).toEqual({
      theme: "system",
      locale: "en",
      clipboardAutoClear: 30,
    });

    const staleEphemeral = {
      settingsOpen: true,
      lastNotifiedVersion: "0.2.1",
      settings: { theme: "dark" },
    } as unknown as Parameters<typeof merge>[0];
    const mergedStale = merge(staleEphemeral, useStore.getState());
    expect(mergedStale.settingsOpen).toBe(false);
    expect(mergedStale.lastNotifiedVersion).toBe("0.2.1");
    expect(mergedStale.settings.theme).toBe("dark");

    const invalidNotified = {
      lastNotifiedVersion: 123,
      settings: { theme: "dark" },
    } as unknown as Parameters<typeof merge>[0];
    expect(merge(invalidNotified, useStore.getState()).lastNotifiedVersion).toBeNull();
  });

  it("resets settings to defaults", async () => {
    useStore.getState().updateSettings({ theme: "dark", clipboardAutoClear: 0 });
    await useStore.getState().resetSettings();
    expect(useStore.getState().settings).toEqual({
      theme: "system",
      locale: "en",
      clipboardAutoClear: 30,
    });
  });

  it("updater no-ops outside Tauri", async () => {
    expect(await useStore.getState().checkForUpdates()).toBe(false);
    await useStore.getState().downloadUpdate();
    await useStore.getState().installUpdate();
    expect(useStore.getState().updateProgress).toBeNull();
    expect(useStore.getState().updateError).toBeNull();
    expect(useStore.getState().updatePendingRestart).toBe(false);
  });

  it("updates search query", () => {
    useStore.getState().setSearchQuery("github");
    expect(useStore.getState().searchQuery).toBe("github");
    useStore.getState().setSearchQuery("");
  });

  it("updates settings partially", () => {
    useStore.getState().updateSettings({ clipboardAutoClear: 15 });
    expect(useStore.getState().settings.clipboardAutoClear).toBe(15);
    expect(useStore.getState().settings.theme).toBe("system");
    // revert
    useStore.getState().updateSettings({ clipboardAutoClear: 30 });
  });

  it("toggles dialogs", () => {
    useStore.getState().setSettingsOpen(true);
    expect(useStore.getState().settingsOpen).toBe(true);
    useStore.getState().setSettingsOpen(false);

    useStore.getState().setAddAccountOpen(true);
    expect(useStore.getState().addAccountOpen).toBe(true);
    useStore.getState().setAddAccountOpen(false);

    useStore.getState().setImportUriOpen(true);
    expect(useStore.getState().importUriOpen).toBe(true);
    useStore.getState().setImportUriOpen(false);

    expect(useStore.getState().sharingAccount).toBeNull();
    useStore.getState().setSharingAccount(null);
  });
});

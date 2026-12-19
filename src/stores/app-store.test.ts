import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DownloadEvent } from "@tauri-apps/plugin-updater";

interface FakeUpdate {
  available: boolean;
  version: string;
  download: (cb?: (e: DownloadEvent) => void) => Promise<void>;
  install: () => Promise<void>;
  close?: () => Promise<void>;
}

let isTauriVal = false;
let supportsInAppUpdatesVal = true;
let checkImpl: () => Promise<FakeUpdate | null> = async () => null;
let relaunchImpl = async () => {};

// Mock localStorage and Tauri modules before store import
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

mock.module("@tauri-apps/plugin-process", () => ({
  relaunch: () => relaunchImpl(),
}));

mock.module("@tauri-apps/plugin-updater", () => ({
  check: () => checkImpl(),
}));

mock.module("@/lib/tauri", () => ({
  isDevBuild: false,
  isTauri: () => isTauriVal,
  supportsInAppUpdates: async () => supportsInAppUpdatesVal,
  resetWindowState: async () => {},
  openFileDialog: async () => null,
  saveFileDialog: async () => null,
  setMaximizeButtonRect: async () => {},
}));

const { useStore } = await import("./app-store");

function fakeUpdate(version: string, install: FakeUpdate["install"] = async () => {}) {
  return {
    available: true,
    version,
    download: async (cb?: (e: DownloadEvent) => void) => {
      cb?.({ event: "Started", data: { contentLength: 100 } });
      cb?.({ event: "Progress", data: { chunkLength: 100 } });
    },
    install,
    close: async () => {},
  } satisfies FakeUpdate;
}

describe("app-store", () => {
  beforeEach(async () => {
    isTauriVal = false;
    supportsInAppUpdatesVal = true;
    checkImpl = async () => null;
    relaunchImpl = async () => {};
    useStore.setState({
      settingsOpen: false,
      lastNotifiedVersion: null,
      updateAvailable: null,
      updateProgress: null,
      updatePendingRestart: false,
      updateUnsupported: false,
      updateError: null,
    });
    // Drop module-level staged handle from earlier tests.
    isTauriVal = true;
    await useStore.getState().checkForUpdates();
    useStore.setState({ updateUnsupported: false });
    isTauriVal = false;
  });
  it("has correct initial state", () => {
    const state = useStore.getState();
    expect(state.workspaces).toEqual([]);
    expect(state.accounts).toEqual([]);
    expect(state.searchQuery).toBe("");
    expect(state.settings.theme).toBe("system");
    expect(state.settings.clipboardAutoClear).toBe(30);
    expect(state.settings.locale).toBe("en");
  });

  it("shares concurrent update checks", async () => {
    isTauriVal = true;
    const check = mock(async () => null);
    checkImpl = check;
    const { checkForUpdates } = useStore.getState();
    const first = checkForUpdates();
    expect(checkForUpdates()).toBe(first);
    await first;
    expect(check).toHaveBeenCalledTimes(1);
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

  it("downloads in the background without auto-installing, then installs on explicit click without re-downloading", async () => {
    isTauriVal = true;
    const calls = { downloads: 0, installs: 0, relaunches: 0 };
    const update = fakeUpdate("0.3.0", async () => {
      calls.installs++;
    });
    checkImpl = async () => ({
      ...update,
      download: async (cb) => {
        calls.downloads++;
        await update.download(cb);
      },
    });
    relaunchImpl = async () => {
      calls.relaunches++;
    };

    expect(await useStore.getState().checkForUpdates()).toBe(true);
    expect(useStore.getState().updateAvailable).toBe("0.3.0");

    await useStore.getState().downloadUpdate();
    expect(calls).toEqual({ downloads: 1, installs: 0, relaunches: 0 });
    expect(useStore.getState().updatePendingRestart).toBe(true);
    expect(useStore.getState().updateProgress).toBeNull();

    await useStore.getState().installUpdate();
    expect(calls).toEqual({ downloads: 1, installs: 1, relaunches: 1 });
  });

  it("keeps the staged download when install fails, so a retry does not re-download", async () => {
    isTauriVal = true;
    let downloads = 0;
    let fail = true;
    const update = fakeUpdate("0.3.0", async () => {
      if (fail) throw new Error("NSIS failed");
    });
    checkImpl = async () => ({
      ...update,
      download: async (cb) => {
        downloads++;
        await update.download(cb);
      },
    });

    await useStore.getState().checkForUpdates();
    await useStore.getState().installUpdate();
    expect(downloads).toBe(1);
    expect(useStore.getState().updateError).toContain("NSIS failed");
    expect(useStore.getState().updateProgress).toBeNull();
    expect(useStore.getState().updateAvailable).toBe("0.3.0");
    expect(useStore.getState().updatePendingRestart).toBe(true);

    fail = false;
    await useStore.getState().installUpdate();
    expect(downloads).toBe(1);
    expect(useStore.getState().updateError).toBeNull();
  });

  it("deduplicates concurrent downloads and installs", async () => {
    isTauriVal = true;
    let downloads = 0;
    let installs = 0;
    let release!: () => void;
    checkImpl = async () => ({
      available: true,
      version: "0.3.0",
      download: async () => {
        downloads++;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      },
      install: async () => {
        installs++;
      },
    });

    const first = useStore.getState().downloadUpdate();
    const second = useStore.getState().installUpdate();
    await new Promise((r) => setTimeout(r, 10));
    release();
    await Promise.all([first, second]);

    expect(downloads).toBe(1);
    expect(installs).toBe(0);
    expect(useStore.getState().updatePendingRestart).toBe(true);
  });

  it("marks updates unsupported when supportsInAppUpdates returns false", async () => {
    isTauriVal = true;
    supportsInAppUpdatesVal = false;
    let checked = 0;
    checkImpl = async () => {
      checked++;
      return fakeUpdate("0.3.0");
    };

    expect(await useStore.getState().checkForUpdates()).toBe(false);
    expect(checked).toBe(0);
    expect(useStore.getState().updateUnsupported).toBe(true);
    expect(useStore.getState().updateAvailable).toBeNull();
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

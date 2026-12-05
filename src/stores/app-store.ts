import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { isValidTheme } from "@/hooks/use-theme";
import {
  accountCreate,
  accountDelete,
  accountExportShare,
  accountImportQr,
  accountImportQrBytes,
  accountImportUri,
  accountList,
  accountMove,
  accountReorder,
  accountUpdate,
  vaultExport,
  vaultImport,
  workspaceCreate,
  workspaceDelete,
  workspaceExport,
  workspaceImport,
  workspaceList,
  workspaceUpdate,
} from "@/lib/commands";
import { isTauri, resetWindowState, supportsInAppUpdates } from "@/lib/tauri";
import type {
  AccountInput,
  AccountPatch,
  AccountShare,
  AccountWithCode,
  AppSettings,
  ImportResult,
  Locale,
  Workspace,
} from "@/types";

export const STORAGE_KEY = "lightauth-store";

export function isValidLocale(value: unknown): value is Locale {
  return value === "en" || value === "id";
}

export function detectLocale(): Locale {
  if (typeof navigator === "undefined" || !navigator.language) return "en";
  return navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  locale: detectLocale(),
  clipboardAutoClear: 30,
};

// Updater handles stay outside the store: `Update` is a class instance with
// methods, not serializable UI state.
let stagedUpdate: Update | null = null;
let stagedDownloaded = false;
let updaterInFlight = false;
const UPDATE_CHECK_TIMEOUT_MS = 15_000;

function setStagedUpdate(next: Update | null, downloaded: boolean) {
  if (stagedUpdate && stagedUpdate !== next) {
    void stagedUpdate.close?.()?.catch(() => {});
  }
  stagedUpdate = next;
  stagedDownloaded = downloaded;
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function ensureDownloaded(set: (partial: Partial<AppState>) => void): Promise<Update | null> {
  if (import.meta.env.DEV) return null;
  let update = stagedUpdate;
  if (!update) {
    const found = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
    if (!found?.available) {
      setStagedUpdate(null, false);
      set({ updateAvailable: null, updatePendingRestart: false });
      return null;
    }
    update = found;
    setStagedUpdate(found, false);
  }
  set({ updateAvailable: update.version });
  if (!stagedDownloaded) {
    set({ updateProgress: { received: 0, total: null } });
    let received = 0;
    let total: number | null = null;
    // Download separately: on Windows `downloadAndInstall()` launches the
    // NSIS installer and exits the process immediately.
    await update.download((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? null;
      if (event.event === "Progress") received += event.data.chunkLength;
      set({ updateProgress: { received, total } });
    });
    stagedDownloaded = true;
    set({ updatePendingRestart: true });
  }
  set({ updateProgress: null });
  return update;
}

export interface AppState {
  // Data
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  accounts: AccountWithCode[];
  searchQuery: string;

  // Settings
  settings: AppSettings;

  // UI
  settingsOpen: boolean;
  /** Last app version the post-update toast was acknowledged for; `null` until initialized on first run. */
  lastNotifiedVersion: string | null;
  addAccountOpen: boolean;
  importUriOpen: boolean;
  editingAccount: AccountWithCode | null;
  sharingAccount: AccountWithCode | null;

  /** Newer release found by `checkForUpdates`. */
  updateAvailable: string | null;
  /** Auto-update download progress (bytes); null when idle. */
  updateProgress: { received: number; total: number | null } | null;
  /** Update downloaded in background waiting explicit user click to install & restart. */
  updatePendingRestart: boolean;
  /** True when the current platform/package does not support in-app updates (e.g. non-AppImage Linux or `.portable` Windows). */
  updateUnsupported: boolean;
  updateError: string | null;

  // Actions
  loadWorkspaces: () => Promise<void>;
  setActiveWorkspace: (id: string) => Promise<void>;
  refreshCodes: () => Promise<void>;
  setSearchQuery: (q: string) => void;

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => Promise<void>;

  // Workspace CRUD
  createWorkspace: (name: string) => Promise<Workspace>;
  updateWorkspace: (id: string, name: string) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;

  // Account CRUD
  createAccount: (input: AccountInput) => Promise<void>;
  updateAccount: (id: string, patch: AccountPatch) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  reorderAccounts: (ids: string[]) => Promise<void>;
  importUri: (uri: string) => Promise<ImportResult>;
  importQr: (path: string) => Promise<ImportResult>;
  importQrBytes: (bytes: Uint8Array) => Promise<ImportResult>;
  exportShare: (id: string) => Promise<AccountShare>;
  moveAccount: (id: string, workspaceId: string) => Promise<void>;

  // Vault
  exportVault: (path: string) => Promise<void>;
  importVault: (path: string) => Promise<ImportResult>;
  exportWorkspace: (workspaceId: string, path: string) => Promise<void>;
  importWorkspace: (workspaceId: string, path: string) => Promise<ImportResult>;

  setSettingsOpen: (open: boolean) => void;
  setLastNotifiedVersion: (version: string | null) => void;
  setAddAccountOpen: (open: boolean) => void;
  setImportUriOpen: (open: boolean) => void;
  setEditingAccount: (account: AccountWithCode | null) => void;
  setSharingAccount: (account: AccountWithCode | null) => void;

  /** Check for newer release; stages its handle without downloading or installing. */
  checkForUpdates: () => Promise<boolean>;
  /** Download available update in background; marks `updatePendingRestart` when ready. */
  downloadUpdate: () => Promise<void>;
  /** Download if needed, install staged update, relaunch (explicit user action). */
  installUpdate: () => Promise<void>;
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      workspaces: [],
      activeWorkspaceId: null,
      accounts: [],
      searchQuery: "",
      settings: DEFAULT_SETTINGS,
      settingsOpen: false,
      lastNotifiedVersion: null,
      addAccountOpen: false,
      importUriOpen: false,
      editingAccount: null,
      sharingAccount: null,
      updateAvailable: null,
      updateProgress: null,
      updatePendingRestart: false,
      updateUnsupported: false,
      updateError: null,

      loadWorkspaces: async () => {
        const workspaces = await workspaceList();
        set({ workspaces });
        const state = get();
        // Auto-select first workspace if none selected or current doesn't exist
        if (!state.activeWorkspaceId || !workspaces.find((w) => w.id === state.activeWorkspaceId)) {
          if (workspaces.length > 0) {
            await get().setActiveWorkspace(workspaces[0].id);
          }
        }
      },

      setActiveWorkspace: async (id) => {
        set({ activeWorkspaceId: id, searchQuery: "" });
        await get().refreshCodes();
      },

      refreshCodes: async () => {
        const { activeWorkspaceId } = get();
        if (!activeWorkspaceId) return;
        const accounts = await accountList(activeWorkspaceId);
        if (get().activeWorkspaceId === activeWorkspaceId) {
          set({ accounts });
        }
      },

      setSearchQuery: (q) => set({ searchQuery: q }),

      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      resetSettings: async () => {
        await resetWindowState();
        set({ settings: { ...DEFAULT_SETTINGS } });
      },

      createWorkspace: async (name) => {
        const ws = await workspaceCreate(name);
        await get().loadWorkspaces();
        return ws;
      },

      updateWorkspace: async (id, name) => {
        await workspaceUpdate(id, name);
        await get().loadWorkspaces();
      },

      deleteWorkspace: async (id) => {
        await workspaceDelete(id);
        await get().loadWorkspaces();
      },

      createAccount: async (input) => {
        const { activeWorkspaceId } = get();
        if (!activeWorkspaceId) throw new Error("No active workspace");
        await accountCreate(activeWorkspaceId, input);
        await get().refreshCodes();
        await get().loadWorkspaces();
      },

      updateAccount: async (id, patch) => {
        await accountUpdate(id, patch);
        await get().refreshCodes();
      },

      deleteAccount: async (id) => {
        await accountDelete(id);
        await get().refreshCodes();
        await get().loadWorkspaces();
      },

      reorderAccounts: async (ids) => {
        await accountReorder(ids);
        await get().refreshCodes();
      },

      importUri: async (uri) => {
        const { activeWorkspaceId } = get();
        if (!activeWorkspaceId) throw new Error("No active workspace");
        const result = await accountImportUri(activeWorkspaceId, uri);
        await get().refreshCodes();
        await get().loadWorkspaces();
        return result;
      },

      importQr: async (path) => {
        const { activeWorkspaceId } = get();
        if (!activeWorkspaceId) throw new Error("No active workspace");
        const result = await accountImportQr(activeWorkspaceId, path);
        await get().refreshCodes();
        await get().loadWorkspaces();
        return result;
      },

      importQrBytes: async (bytes) => {
        const { activeWorkspaceId } = get();
        if (!activeWorkspaceId) throw new Error("No active workspace");
        const result = await accountImportQrBytes(activeWorkspaceId, Array.from(bytes));
        await get().refreshCodes();
        await get().loadWorkspaces();
        return result;
      },

      exportShare: async (id) => {
        return accountExportShare(id);
      },

      moveAccount: async (id, workspaceId) => {
        await accountMove(id, workspaceId);
        await get().refreshCodes();
        await get().loadWorkspaces();
      },

      exportVault: async (path) => {
        await vaultExport(path);
      },

      importVault: async (path) => {
        const result = await vaultImport(path);
        await get().loadWorkspaces();
        await get().refreshCodes();
        return result;
      },

      exportWorkspace: async (workspaceId, path) => {
        await workspaceExport(workspaceId, path);
      },

      importWorkspace: async (workspaceId, path) => {
        const result = await workspaceImport(workspaceId, path);
        await get().loadWorkspaces();
        await get().refreshCodes();
        return result;
      },

      setSettingsOpen: (open) => set({ settingsOpen: open }),
      setLastNotifiedVersion: (version) => set({ lastNotifiedVersion: version }),
      setAddAccountOpen: (open) => set({ addAccountOpen: open }),
      setImportUriOpen: (open) => set({ importUriOpen: open }),
      setEditingAccount: (account) => set({ editingAccount: account }),
      setSharingAccount: (account) => set({ sharingAccount: account }),

      checkForUpdates: async () => {
        if (!isTauri() || (!import.meta.env.DEV && !(await supportsInAppUpdates()))) {
          set({ updateUnsupported: true, updateError: null });
          return false;
        }
        if (updaterInFlight) return Boolean(stagedUpdate && get().updateAvailable);
        // Already resolved this launch: skip the duplicate network check.
        if (stagedUpdate && get().updateAvailable) {
          set({ updateError: null });
          return true;
        }
        updaterInFlight = true;
        try {
          const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
          if (!update?.available) {
            setStagedUpdate(null, false);
            set({ updateAvailable: null, updatePendingRestart: false, updateUnsupported: false });
            return false;
          }
          if (import.meta.env.DEV) {
            // A dev build can inspect available releases without staging an installer.
            await update.close?.()?.catch(() => {});
          } else {
            setStagedUpdate(update, false);
          }
          set({ updateAvailable: update.version, updateError: null, updateUnsupported: false });
          return true;
        } finally {
          updaterInFlight = false;
        }
      },

      downloadUpdate: async () => {
        if (!isTauri() || import.meta.env.DEV || updaterInFlight) return;
        updaterInFlight = true;
        try {
          if (!(await supportsInAppUpdates())) {
            set({ updateUnsupported: true, updateError: null });
            return;
          }
          set({ updateError: null, updateUnsupported: false });
          await ensureDownloaded(set);
        } catch (e) {
          if (!stagedDownloaded) setStagedUpdate(null, false);
          set({ updateProgress: null, updateError: formatError(e) });
        } finally {
          updaterInFlight = false;
        }
      },

      installUpdate: async () => {
        if (!isTauri() || import.meta.env.DEV || updaterInFlight) return;
        updaterInFlight = true;
        try {
          set({ updateError: null });
          const update = await ensureDownloaded(set);
          if (!update) return;
          await update.install();
          await relaunch();
        } catch (e) {
          if (!stagedDownloaded) setStagedUpdate(null, false);
          set({ updateProgress: null, updateError: formatError(e) });
        } finally {
          updaterInFlight = false;
        }
      },
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        activeWorkspaceId: state.activeWorkspaceId,
        lastNotifiedVersion: state.lastNotifiedVersion,
        settings: state.settings,
      }),
      // Deep-merge + validate settings so newer keys keep defaults and unknown
      // persisted values (e.g. removed themes/locales or corrupt entries) cannot crash IntlProvider.
      merge: (persisted, current) => {
        const p =
          typeof persisted === "object" && persisted !== null
            ? (persisted as Partial<AppState>)
            : {};
        const raw =
          typeof p.settings === "object" && p.settings !== null
            ? (p.settings as Partial<Record<keyof AppSettings, unknown>>)
            : {};
        const lastNotifiedVersion =
          typeof p.lastNotifiedVersion === "string" || p.lastNotifiedVersion === null
            ? p.lastNotifiedVersion
            : current.lastNotifiedVersion;
        return {
          ...current,
          activeWorkspaceId:
            typeof p.activeWorkspaceId === "string" || p.activeWorkspaceId === null
              ? p.activeWorkspaceId
              : current.activeWorkspaceId,
          lastNotifiedVersion,
          settings: {
            theme: isValidTheme(raw.theme) ? raw.theme : current.settings.theme,
            locale: isValidLocale(raw.locale) ? raw.locale : current.settings.locale,
            clipboardAutoClear:
              typeof raw.clipboardAutoClear === "number" && Number.isFinite(raw.clipboardAutoClear)
                ? raw.clipboardAutoClear
                : current.settings.clipboardAutoClear,
          },
        };
      },
    },
  ),
);

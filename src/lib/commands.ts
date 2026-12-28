import { invoke } from "@tauri-apps/api/core";

import { isTauri } from "@/lib/tauri";
import type {
  AccountInput,
  AccountPatch,
  AccountShare,
  AccountWithCode,
  ImportResult,
  Workspace,
} from "@/types";

function requireTauri() {
  if (!isTauri()) throw new Error("Desktop runtime required");
}

// Vault
export const vaultExport = (path: string) => {
  requireTauri();
  return invoke<void>("vault_export", { path });
};
export const vaultImport = (path: string) => {
  requireTauri();
  return invoke<ImportResult>("vault_import", { path });
};

// Workspaces
export const workspaceList = () => {
  if (!isTauri()) return Promise.resolve([] as Workspace[]);
  return invoke<Workspace[]>("workspace_list");
};
export const workspaceCreate = (name: string) => {
  requireTauri();
  return invoke<Workspace>("workspace_create", { name });
};
export const workspaceUpdate = (id: string, name: string) => {
  requireTauri();
  return invoke<Workspace>("workspace_update", { id, name });
};
export const workspaceDelete = (id: string) => {
  requireTauri();
  return invoke<void>("workspace_delete", { id });
};
export const workspaceExport = (workspaceId: string, path: string) => {
  requireTauri();
  return invoke<void>("workspace_export", { workspaceId, path });
};
export const workspaceImport = (workspaceId: string, path: string) => {
  requireTauri();
  return invoke<ImportResult>("workspace_import", { workspaceId, path });
};

// Accounts
export const accountList = (workspaceId: string) => {
  if (!isTauri()) return Promise.resolve([] as AccountWithCode[]);
  return invoke<AccountWithCode[]>("account_list", { workspaceId });
};
export const accountSecret = (id: string) => {
  requireTauri();
  return invoke<string>("account_secret", { id });
};
export const accountCreate = (workspaceId: string, input: AccountInput) => {
  requireTauri();
  return invoke<void>("account_create", { workspaceId, input });
};
export const accountUpdate = (id: string, patch: AccountPatch) => {
  requireTauri();
  return invoke<void>("account_update", { id, patch });
};
export const accountDelete = (id: string) => {
  requireTauri();
  return invoke<void>("account_delete", { id });
};
export const accountReorder = (ids: string[]) => {
  requireTauri();
  return invoke<void>("account_reorder", { ids });
};
export const accountImportUri = (workspaceId: string, uri: string) => {
  requireTauri();
  return invoke<ImportResult>("account_import_uri", { workspaceId, uri });
};
export const accountImportQr = (workspaceId: string, path: string) => {
  requireTauri();
  return invoke<ImportResult>("account_import_qr", { workspaceId, path });
};
export const accountImportQrBytes = (workspaceId: string, bytes: number[]) => {
  requireTauri();
  return invoke<ImportResult>("account_import_qr_bytes", { workspaceId, bytes });
};
export const accountExportShare = (id: string) => {
  requireTauri();
  return invoke<AccountShare>("account_export_share", { id });
};
export const accountMove = (id: string, workspaceId: string) => {
  requireTauri();
  return invoke<void>("account_move", { id, workspaceId });
};

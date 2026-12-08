import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ImagePlus, Link, Loader2, Plus } from "lucide-react";
import { useTranslations } from "use-intl";

import { ToastContainer, toastError, toastInfo, toastSuccess } from "@kumix/ui/custom/toast";
import { SoundProvider } from "@kumix/ui/lib/sound";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@kumix/ui/motion/dropdown-menu";
import { TooltipProvider } from "@kumix/ui/motion/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@kumix/ui/ui/dialog";
import { AccountForm } from "@/components/accounts/account-form";
import { AccountList } from "@/components/accounts/account-list";
import { ImportUriDialog } from "@/components/accounts/import-uri";
import { ShareAccountDialog } from "@/components/accounts/share-account-dialog";
import { TitleBar } from "@/components/layout/title-bar";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { SearchBar } from "@/components/shared/search-bar";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { useTheme } from "@/hooks/use-theme";
import { useTotp } from "@/hooks/use-totp";
import { isTauri, openFileDialog, supportsInAppUpdates } from "@/lib/tauri";
import { useStore } from "@/stores/app-store";

const QR_IMAGE_EXT = /\.(png|jpe?g|bmp|webp)$/i;

function hasBlockingModal(): boolean {
  const s = useStore.getState();
  return Boolean(
    s.settingsOpen ||
      s.addAccountOpen ||
      s.importUriOpen ||
      s.editingAccount ||
      s.sharingAccount ||
      document.querySelector(
        '[role="dialog"][aria-modal="true"]:not([data-closed]), [role="alertdialog"]:not([data-closed])',
      ),
  );
}

export default function App() {
  useTheme();
  useTotp();
  useKeyboardShortcuts();
  const t = useTranslations("App");
  const updaterT = useTranslations("Updater");

  const loadWorkspaces = useStore((s) => s.loadWorkspaces);
  const addAccountOpen = useStore((s) => s.addAccountOpen);
  const setAddAccountOpen = useStore((s) => s.setAddAccountOpen);
  const importUriOpen = useStore((s) => s.importUriOpen);
  const setImportUriOpen = useStore((s) => s.setImportUriOpen);
  const editingAccount = useStore((s) => s.editingAccount);
  const setEditingAccount = useStore((s) => s.setEditingAccount);
  const sharingAccount = useStore((s) => s.sharingAccount);
  const setSharingAccount = useStore((s) => s.setSharingAccount);
  const importQr = useStore((s) => s.importQr);
  const importQrBytes = useStore((s) => s.importQrBytes);
  const [importing, setImporting] = useState(false);
  const importingRef = useRef(false);
  const [dragActive, setDragActive] = useState(false);

  // Silent update check once per launch on supported packaged builds;
  // auto-downloads in background, waits for manual click on "Restart to update"
  // in the title bar before installing.
  useEffect(() => {
    if (import.meta.env.DEV || !isTauri()) return;
    let active = true;
    void supportsInAppUpdates()
      .then((supported) => (supported && active ? useStore.getState().checkForUpdates() : false))
      .then((available) => (available && active ? useStore.getState().downloadUpdate() : undefined))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Show a one-time confirmation toast after restarting into a newly installed version.
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const frame = requestAnimationFrame(() => {
      if (!active) return;
      const state = useStore.getState();
      const previous = state.lastNotifiedVersion;
      if (previous === __APP_VERSION__) return;
      if (previous === null) {
        state.setLastNotifiedVersion(__APP_VERSION__);
        return;
      }
      const shown = toastSuccess({
        id: "updater-updated",
        message: updaterT("updated", { version: __APP_VERSION__ }),
        duration: 6000,
      });
      if (shown) state.setLastNotifiedVersion(__APP_VERSION__);
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [updaterT]);

  // Suppress WebView's browser context menu (Reload/Save As/Inspect) in packaged
  // production builds while keeping dev tools available and native Copy/Paste
  // working inside editable fields or selected text.
  useEffect(() => {
    if (import.meta.env.DEV || !isTauri()) return;
    const onContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const target =
        event.target instanceof HTMLElement
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      if (
        target?.isContentEditable ||
        target?.closest(
          'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]), textarea',
        ) ||
        window.getSelection()?.toString().trim()
      ) {
        return;
      }
      event.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    loadWorkspaces();
  }, [loadWorkspaces]);

  const runQrImportPaths = useCallback(
    async (paths: string[]) => {
      if (importingRef.current) return;
      const imagePaths = paths.filter((p) => QR_IMAGE_EXT.test(p));
      if (imagePaths.length === 0) {
        toastInfo({ message: t("dropQrUnsupported") });
        return;
      }
      importingRef.current = true;
      setImporting(true);
      let imported = 0;
      let skipped = 0;
      let lastErr: unknown = null;
      try {
        for (const path of imagePaths) {
          try {
            const result = await importQr(path);
            imported += result.imported;
            skipped += result.skipped;
          } catch (err) {
            lastErr = err;
          }
        }
        if (imported > 0 || skipped > 0) {
          toastSuccess({ message: t("qrImported", { imported, skipped }) });
        }
        if (lastErr) {
          toastError({
            message: t("qrImportFailed", {
              error: lastErr instanceof Error ? lastErr.message : String(lastErr),
            }),
          });
        }
      } finally {
        importingRef.current = false;
        setImporting(false);
      }
    },
    [importQr, t],
  );

  // Clipboard image paste (`Ctrl+V` outside text inputs) & Tauri drag-and-drop QR import.
  useEffect(() => {
    if (!isTauri()) return;

    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        importingRef.current ||
        target?.isContentEditable ||
        target?.closest("input, textarea") ||
        hasBlockingModal()
      ) {
        return;
      }
      const items = event.clipboardData?.items;
      if (!items) return;
      const imageItem = Array.from(items).find((item) => item.type.startsWith("image/"));
      const file = imageItem?.getAsFile();
      if (!file) return;
      event.preventDefault();
      importingRef.current = true;
      setImporting(true);
      void file
        .arrayBuffer()
        .then((buf) => importQrBytes(new Uint8Array(buf)))
        .then((result) => {
          toastSuccess({
            message: t("qrImported", { imported: result.imported, skipped: result.skipped }),
          });
        })
        .catch((err) => {
          toastError({
            message: t("qrImportFailed", {
              error: err instanceof Error ? err.message : String(err),
            }),
          });
        })
        .finally(() => {
          importingRef.current = false;
          setImporting(false);
        });
    };

    window.addEventListener("paste", onPaste);
    const unlistenDrag = getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        if (!importingRef.current && !hasBlockingModal()) setDragActive(true);
      } else if (event.payload.type === "leave") {
        setDragActive(false);
      } else if (event.payload.type === "drop") {
        setDragActive(false);
        if (!importingRef.current && !hasBlockingModal()) {
          void runQrImportPaths(event.payload.paths);
        }
      }
    });

    return () => {
      window.removeEventListener("paste", onPaste);
      void unlistenDrag.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [importQrBytes, runQrImportPaths, t]);

  const handleImportQr = async () => {
    const path = await openFileDialog({
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "bmp", "webp"] }],
    });
    if (!path) return;
    await runQrImportPaths([path]);
  };

  return (
    <SoundProvider>
      <TooltipProvider delay={300}>
        <div className="bg-background text-foreground relative flex h-full w-full flex-col overflow-hidden select-none">
          <TitleBar />
          <SearchBar />
          <AccountList />

          {/* Bottom action bar */}
          <div className="border-border border-t">
            <div className="mx-auto w-full max-w-120 p-3">
              <DropdownMenu>
                <DropdownMenuTrigger>
                  <button
                    type="button"
                    className="bg-primary text-primary-foreground hover:bg-primary/90 flex w-full cursor-pointer items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium"
                  >
                    <Plus className="size-4" />
                    {t("addAccount")}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center" className="w-114 max-w-[calc(100vw-1.5rem)]">
                  <DropdownMenuItem onSelect={() => setAddAccountOpen(true)}>
                    <Plus className="mr-2 size-4" />
                    {t("manualEntry")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setImportUriOpen(true)}>
                    <Link className="mr-2 size-4" />
                    {t("importUri")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={handleImportQr}>
                    <ImagePlus className="mr-2 size-4" />
                    {t("importQr")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {/* Dialogs */}
          <AccountForm open={addAccountOpen} onOpenChange={setAddAccountOpen} />
          <AccountForm
            open={!!editingAccount}
            onOpenChange={(v) => !v && setEditingAccount(null)}
            account={editingAccount}
          />
          <ShareAccountDialog
            open={!!sharingAccount}
            onOpenChange={(v) => !v && setSharingAccount(null)}
            account={sharingAccount}
          />
          <ImportUriDialog open={importUriOpen} onOpenChange={setImportUriOpen} />

          {dragActive && (
            <div className="border-primary/60 bg-background/85 pointer-events-none fixed inset-x-3 top-12 bottom-3 z-50 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed backdrop-blur-xs">
              <ImagePlus className="text-primary size-8" />
              <p className="text-sm font-medium">{t("dropQrOverlay")}</p>
            </div>
          )}

          {/* Import progress dialog */}
          <Dialog open={importing} onOpenChange={() => {}}>
            <DialogContent
              className="border-border max-w-56 rounded-xl p-5 sm:max-w-56"
              showCloseButton={false}
            >
              <div className="flex flex-col items-center gap-3 py-2">
                <Loader2 className="text-primary size-8 animate-spin" />
                <DialogTitle className="text-center text-sm font-medium">
                  {t("importing")}
                </DialogTitle>
                <DialogDescription className="text-muted-foreground text-center text-xs">
                  {t("importingHint")}
                </DialogDescription>
              </div>
            </DialogContent>
          </Dialog>
        </div>
        <SettingsDialog />
        <ToastContainer position="bottom-right" />
      </TooltipProvider>
    </SoundProvider>
  );
}

import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { ImagePlus, Link, Loader2, Plus } from "lucide-react";
import { useTranslations } from "use-intl";

import { ToastContainer, toastError, toastSuccess } from "@kumix/ui/custom/toast";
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
import { Header } from "@/components/layout/header";
import { SettingsModal } from "@/components/settings/settings-modal";
import { SearchBar } from "@/components/shared/search-bar";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { useTheme } from "@/hooks/use-theme";
import { useTotp } from "@/hooks/use-totp";
import { isTauri } from "@/lib/tauri";
import { useStore } from "@/stores/app-store";

export default function App() {
  useTheme();
  useTotp();
  useKeyboardShortcuts();
  const t = useTranslations("App");

  const loadWorkspaces = useStore((s) => s.loadWorkspaces);
  const addAccountOpen = useStore((s) => s.addAccountOpen);
  const setAddAccountOpen = useStore((s) => s.setAddAccountOpen);
  const importUriOpen = useStore((s) => s.importUriOpen);
  const setImportUriOpen = useStore((s) => s.setImportUriOpen);
  const editingAccount = useStore((s) => s.editingAccount);
  const setEditingAccount = useStore((s) => s.setEditingAccount);
  const importQr = useStore((s) => s.importQr);
  const [importing, setImporting] = useState(false);

  // Silent update check once per launch; auto-downloads in background, waits
  // for manual click on "Restart to update" in header before installing.
  useEffect(() => {
    void useStore
      .getState()
      .checkForUpdates()
      .then((available) => (available ? useStore.getState().downloadUpdate() : undefined))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    loadWorkspaces();
  }, [loadWorkspaces]);

  const handleImportQr = async () => {
    const path = await openDialog({
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "bmp", "webp"] }],
      multiple: false,
    });
    if (!path) return;
    setImporting(true);
    try {
      const result = await importQr(path as string);
      toastSuccess({
        message: t("qrImported", { imported: result.imported, skipped: result.skipped }),
      });
    } catch (err) {
      toastError({ message: t("qrImportFailed", { error: String(err) }) });
    } finally {
      setImporting(false);
    }
  };

  return (
    <SoundProvider>
      <TooltipProvider delay={300}>
        <div className="bg-background text-foreground flex h-full w-full flex-col select-none">
          <Header />
          <SearchBar />
          <AccountList />

          {/* Bottom action bar */}
          <div className="border-border border-t p-3">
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

          {/* Dialogs */}
          <AccountForm open={addAccountOpen} onOpenChange={setAddAccountOpen} />
          <AccountForm
            open={!!editingAccount}
            onOpenChange={(v) => !v && setEditingAccount(null)}
            account={editingAccount}
          />
          <ImportUriDialog open={importUriOpen} onOpenChange={setImportUriOpen} />
          <SettingsModal />

          {/* Import progress dialog */}
          <Dialog open={importing} onOpenChange={() => {}}>
            <DialogContent className="max-w-56 sm:max-w-56" showCloseButton={false}>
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

          <ToastContainer />
        </div>
      </TooltipProvider>
    </SoundProvider>
  );
}

import { useStore } from "@/stores/app-store";

const OPEN_MODAL_SELECTOR =
  '[role="dialog"][aria-modal="true"]:not([data-closed]), [role="alertdialog"]:not([data-closed])';

/** True while any store-driven dialog or any open modal / alertdialog is on screen. */
export function hasBlockingModal(): boolean {
  const s = useStore.getState();
  return Boolean(
    s.settingsOpen ||
      s.addAccountOpen ||
      s.importUriOpen ||
      s.editingAccount ||
      s.sharingAccount ||
      document.querySelector(OPEN_MODAL_SELECTOR),
  );
}

import { useEffect } from "react";

import { isTauri } from "@/lib/tauri";
import { useStore } from "@/stores/app-store";

export function useKeyboardShortcuts() {
  useEffect(() => {
    const prodDesktop = isTauri() && !import.meta.env.DEV;
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;

      const mod = e.ctrlKey || e.metaKey;
      // CapsLock / non-QWERTY layouts must not break letter matching.
      const key = e.key.toLowerCase();

      if (
        prodDesktop &&
        (e.key === "F3" ||
          e.key === "F5" ||
          e.key === "F12" ||
          (mod &&
            !e.altKey &&
            (key === "r" ||
              key === "s" ||
              key === "p" ||
              key === "u" ||
              key === "g" ||
              (e.shiftKey && key === "f"))) ||
          (mod && e.shiftKey && !e.altKey && (key === "i" || key === "j")))
      ) {
        e.preventDefault();
        return;
      }

      if (!mod || e.altKey || e.shiftKey) return;
      // Ctrl/Cmd+letter shortcuts must not fire while a dialog is open, or
      // they would interrupt typing in its inputs.
      const s = useStore.getState();
      const inModal =
        s.settingsOpen ||
        s.addAccountOpen ||
        s.importUriOpen ||
        !!s.editingAccount ||
        !!s.sharingAccount ||
        Boolean(
          document.querySelector(
            '[role="dialog"][aria-modal="true"]:not([data-closed]), [role="alertdialog"]:not([data-closed])',
          ),
        );
      if (inModal) {
        if (prodDesktop && key === "f") e.preventDefault();
        return;
      }

      if (key >= "1" && key <= "9") {
        // Ctrl+1..9 → switch workspace
        const idx = Number.parseInt(key, 10) - 1;
        if (s.workspaces[idx]) {
          e.preventDefault();
          void s.setActiveWorkspace(s.workspaces[idx].id);
        }
        return;
      }
      switch (key) {
        case "n":
          e.preventDefault();
          s.setAddAccountOpen(true);
          break;
        case "i":
          e.preventDefault();
          s.setImportUriOpen(true);
          break;
        case ",":
          e.preventDefault();
          s.setSettingsOpen(true);
          break;
        case "k":
        case "f":
          e.preventDefault();
          document.getElementById("search-input")?.focus();
          break;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}

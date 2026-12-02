import { useEffect } from "react";

import { useStore } from "@/stores/app-store";

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      // Ctrl/Cmd+letter shortcuts must not fire while a dialog is open, or
      // they would interrupt typing in its inputs.
      const s = useStore.getState();
      const inModal = s.settingsOpen || s.addAccountOpen || s.importUriOpen || !!s.editingAccount;
      if (inModal) return;
      // CapsLock / non-QWERTY layouts must not break letter matching.
      const key = e.key.toLowerCase();
      if (key >= "1" && key <= "9") {
        // Ctrl+1..9 → switch workspace
        const idx = Number.parseInt(key) - 1;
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

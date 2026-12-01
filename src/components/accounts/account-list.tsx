import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Reorder } from "framer-motion";
import { Check, Copy, GripVertical, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { ConfirmDialog } from "@kumix/ui/custom/confirm-dialog";
import { toastSuccess } from "@kumix/ui/custom/toast";
import {
  type SwipeableListItem as SLItem,
  type SwipeAction,
  SwipeableList,
} from "@kumix/ui/motion/swipeable-list";
import { Button } from "@kumix/ui/ui/button";
import { CountdownRing } from "@/components/shared/countdown-ring";
import { formatCode, issuerInitial } from "@/lib/format";
import { useStore } from "@/stores/app-store";
import type { AccountWithCode } from "@/types";

const LONG_PRESS_MS = 500;

export function AccountList() {
  const accounts = useStore((s) => s.accounts);
  const searchQuery = useStore((s) => s.searchQuery);
  const setEditingAccount = useStore((s) => s.setEditingAccount);
  const deleteAccount = useStore((s) => s.deleteAccount);
  const reorderAccounts = useStore((s) => s.reorderAccounts);
  const t = useTranslations("AccountList");

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [reorderIds, setReorderIds] = useState<string[]>([]);
  const [accountToDelete, setAccountToDelete] = useState<AccountWithCode | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const handleCopy = useCallback(
    async (id: string, code: string) => {
      try {
        await writeText(code);
      } catch {
        navigator.clipboard.writeText(code).catch(() => {});
      }
      setCopiedId(id);
      toastSuccess({ message: t("codeCopied") });
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1500);

      // Auto-clear clipboard
      const autoClearSec = useStore.getState().settings.clipboardAutoClear;
      if (autoClearSec > 0) {
        if (clearTimer.current) clearTimeout(clearTimer.current);
        clearTimer.current = setTimeout(async () => {
          try {
            const current = await readText();
            if (current === code) {
              await writeText("");
            }
          } catch {
            // ignore
          }
        }, autoClearSec * 1000);
      }
    },
    [t],
  );

  const filteredAccounts = useMemo(() => {
    if (!searchQuery) return accounts;
    const q = searchQuery.toLowerCase();
    return accounts.filter(
      (a) => a.issuer.toLowerCase().includes(q) || a.account.toLowerCase().includes(q),
    );
  }, [accounts, searchQuery]);

  // Enter reorder mode
  const enterReorder = useCallback(() => {
    if (searchQuery) return; // no reorder while filtering
    setReorderIds(accounts.map((a) => a.id));
    setReordering(true);
  }, [accounts, searchQuery]);

  // Save reorder
  const saveReorder = useCallback(async () => {
    await reorderAccounts(reorderIds);
    setReordering(false);
    toastSuccess({ message: t("orderSaved") });
  }, [reorderIds, reorderAccounts, t]);

  // Cancel on Escape
  useEffect(() => {
    if (!reordering) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setReordering(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [reordering]);

  // Long press handlers — cancel if pointer moves, scrolls, or interacts with scrollbar/buttons
  const MOVE_THRESHOLD = 10;

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = undefined;
    }
    pointerStart.current = null;
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;

      // Ignore scrollbar click (scrollbar gutter is beyond client dimensions)
      const rect = e.currentTarget.getBoundingClientRect();
      if (e.clientX >= rect.left + e.currentTarget.clientWidth) return;
      if (e.clientY >= rect.top + e.currentTarget.clientHeight) return;

      // Ignore sub-buttons (e.g. copy button)
      const target = e.target as HTMLElement | null;
      if (target?.closest("button")) return;

      // Only activate on account item
      if (!target?.closest("[role='button']")) return;

      pointerStart.current = { x: e.clientX, y: e.clientY };
      longPressTimer.current = setTimeout(enterReorder, LONG_PRESS_MS);
    },
    [enterReorder],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!pointerStart.current || !longPressTimer.current) return;
      const dx = e.clientX - pointerStart.current.x;
      const dy = e.clientY - pointerStart.current.y;
      if (Math.abs(dx) > MOVE_THRESHOLD || Math.abs(dy) > MOVE_THRESHOLD) {
        cancelLongPress();
      }
    },
    [cancelLongPress],
  );

  // Cleanup auto-clear timer on unmount
  useEffect(() => {
    return () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    };
  }, []);

  // Swipe actions
  const handleAction = useCallback(
    async (payload: { item: SLItem; action: { id: string }; side: string }) => {
      const account = filteredAccounts.find((a) => a.id === payload.item.id);
      if (!account) return;

      switch (payload.action.id) {
        case "copy":
          await handleCopy(account.id, account.code);
          break;
        case "edit":
          setEditingAccount(account);
          break;
        case "delete":
          setAccountToDelete(account);
          break;
      }
    },
    [filteredAccounts, setEditingAccount, handleCopy],
  );

  const leftActions: SwipeAction[] = [
    { id: "copy", label: t("copy"), icon: <Copy className="size-4" />, tone: "success" },
  ];

  const rightActions: SwipeAction[] = [
    { id: "edit", label: t("edit"), icon: <Pencil className="size-4" />, tone: "primary" },
    { id: "delete", label: t("delete"), icon: <Trash2 className="size-4" />, tone: "danger" },
  ];

  if (accounts.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="bg-muted flex size-12 items-center justify-center rounded-full">
          <Copy className="text-muted-foreground size-6" />
        </div>
        <h3 className="mt-3 text-sm font-semibold">{t("noAccounts")}</h3>
        <p className="text-muted-foreground mt-1 text-xs">{t("noAccountsHint")}</p>
      </div>
    );
  }

  if (filteredAccounts.length === 0) {
    return (
      <div className="text-muted-foreground flex flex-1 items-center justify-center p-8 text-center text-sm">
        {t("noMatches", { query: searchQuery })}
      </div>
    );
  }

  // Reorder mode
  if (reordering) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="border-border bg-accent/50 flex items-center justify-between border-b px-4 py-2">
          <span className="text-muted-foreground text-xs font-medium">{t("dragToReorder")}</span>
          <div className="flex gap-1.5">
            <Button size="xs" variant="ghost" onClick={() => setReordering(false)}>
              {t("cancel")}
            </Button>
            <Button size="xs" onClick={saveReorder}>
              {t("done")}
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-none px-3 py-2">
          <Reorder.Group
            axis="y"
            values={reorderIds}
            onReorder={setReorderIds}
            className="space-y-2"
          >
            {reorderIds.map((id) => {
              const a = accounts.find((acc) => acc.id === id);
              if (!a) return null;
              return (
                <Reorder.Item
                  key={id}
                  value={id}
                  className="border-border bg-card flex cursor-grab items-center gap-3 rounded-xl border px-3 py-2.5 shadow-sm active:cursor-grabbing active:shadow-md"
                >
                  <GripVertical className="text-muted-foreground size-4 shrink-0" />
                  <div className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                    {issuerInitial(a.issuer)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.issuer}</p>
                    <p className="text-muted-foreground truncate text-xs">{a.account}</p>
                  </div>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </div>
      </div>
    );
  }

  // Normal swipeable list
  const items: SLItem[] = filteredAccounts.map((a) => {
    const isCopied = copiedId === a.id;
    return {
      id: a.id,
      content: (
        <div
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 select-none"
          onClick={() => handleCopy(a.id, a.code)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") handleCopy(a.id, a.code);
          }}
          role="button"
          tabIndex={0}
        >
          <div
            className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors ${
              isCopied
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-primary/10 text-primary"
            }`}
          >
            {isCopied ? <Check className="size-4" /> : issuerInitial(a.issuer)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-foreground truncate text-sm font-medium">{a.issuer}</p>
            <p className="text-muted-foreground truncate text-xs">{a.account}</p>
          </div>
          <div
            className="flex shrink-0 items-center gap-2"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            role="presentation"
          >
            <button
              type="button"
              className={`cursor-pointer font-mono text-base font-bold tracking-wider tabular-nums transition-colors ${
                isCopied ? "text-emerald-600 dark:text-emerald-400" : "hover:text-primary"
              }`}
              onClick={(e) => {
                e.stopPropagation();
                handleCopy(a.id, a.code);
              }}
            >
              {isCopied ? (
                <span className="flex items-center gap-1">
                  <Check className="size-3.5" />
                  {t("copied")}
                </span>
              ) : (
                formatCode(a.code)
              )}
            </button>
            <CountdownRing secondsRemaining={a.seconds_remaining} period={a.period} size={20} />
          </div>
        </div>
      ),
      leftActions,
      rightActions,
    };
  });

  return (
    <>
      <div
        className="flex-1 overflow-y-auto overscroll-none px-3 py-2"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelLongPress}
        onPointerLeave={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onScroll={cancelLongPress}
      >
        <SwipeableList
          items={items}
          onAction={handleAction}
          closeOnAction
          classNames={{ surface: "!cursor-default bg-card shadow-sm dark:shadow-none min-h-auto" }}
        />
      </div>

      <ConfirmDialog
        open={!!accountToDelete}
        onOpenChange={(open) => !open && setAccountToDelete(null)}
        title={t("deleteTitle")}
        description={t("deleteDescription", {
          issuer: accountToDelete?.issuer ?? "",
          account: accountToDelete?.account ?? "",
        })}
        confirmText={t("delete")}
        cancelText={t("cancel")}
        onConfirm={async () => {
          if (accountToDelete) {
            await deleteAccount(accountToDelete.id);
            toastSuccess({ message: t("deleted") });
            setAccountToDelete(null);
          }
        }}
      />
    </>
  );
}

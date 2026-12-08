import { useEffect, useMemo, useRef, useState } from "react";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Check, Copy, Eye, EyeOff, Loader2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { toastError, toastSuccess } from "@kumix/ui/custom/toast";
import { Button } from "@kumix/ui/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kumix/ui/ui/dialog";
import { useStore } from "@/stores/app-store";
import type { AccountShare, AccountWithCode } from "@/types";

interface ShareAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: AccountWithCode | null;
}

const QUIET_ZONE = 4;

export function ShareAccountDialog({ open, onOpenChange, account }: ShareAccountDialogProps) {
  const t = useTranslations("ShareAccount");
  const exportShare = useStore((s) => s.exportShare);

  const [share, setShare] = useState<AccountShare | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUri, setShowUri] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      if (clearTimer.current) clearTimeout(clearTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !account) {
      setShare(null);
      setError(null);
      setShowUri(false);
      setCopied(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    void exportShare(account.id)
      .then((data) => {
        if (active) setShare(data);
      })
      .catch((err) => {
        if (active)
          setError(t("loadFailed", { error: err instanceof Error ? err.message : String(err) }));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, account, exportShare, t]);

  const svgPath = useMemo(() => {
    if (!share) return "";
    const { qr_size: size, qr_modules: modules } = share;
    const parts: string[] = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (modules[r * size + c]) {
          parts.push(`M${c + QUIET_ZONE},${r + QUIET_ZONE}h1v1h-1z`);
        }
      }
    }
    return parts.join("");
  }, [share]);

  const handleCopyUri = async () => {
    if (!share) return;
    const uri = share.uri;
    try {
      await writeText(uri);
    } catch {
      try {
        await navigator.clipboard.writeText(uri);
      } catch {
        toastError({ message: t("copyFailed") });
        return;
      }
    }
    setCopied(true);
    toastSuccess({ message: t("uriCopied") });
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1500);

    const autoClearSec = useStore.getState().settings.clipboardAutoClear;
    if (autoClearSec > 0) {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(async () => {
        try {
          if ((await readText()) === uri) {
            await writeText("");
          }
        } catch {
          // ignore
        }
      }, autoClearSec * 1000);
    }
  };

  const viewSize = share ? share.qr_size + QUIET_ZONE * 2 : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border max-h-[85vh] max-w-95 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-95">
        <DialogHeader className="border-border min-w-0 border-b px-5 py-4 pr-12">
          <DialogTitle className="text-base font-semibold">{t("title")}</DialogTitle>
          {account && (
            <DialogDescription className="truncate text-xs">
              {account.account ? `${account.issuer} — ${account.account}` : account.issuer}
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="flex max-h-[calc(85vh-9rem)] flex-col items-center gap-3 overflow-y-auto overscroll-none px-5 py-4">
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2
                className="text-muted-foreground size-6 animate-spin"
                aria-label={t("loading")}
              />
            </div>
          ) : error ? (
            <p className="text-destructive py-6 text-center text-xs">{error}</p>
          ) : share ? (
            <>
              {share.qr_size > 0 ? (
                <div className="border-border rounded-xl border bg-white p-3 shadow-xs">
                  <svg
                    role="img"
                    aria-label={t("qrAlt", { issuer: account?.issuer ?? "" })}
                    viewBox={`0 0 ${viewSize} ${viewSize}`}
                    className="size-48"
                    shapeRendering="crispEdges"
                  >
                    <rect width={viewSize} height={viewSize} fill="#ffffff" />
                    <path d={svgPath} fill="#000000" />
                  </svg>
                </div>
              ) : (
                <p className="border-border bg-muted/40 text-muted-foreground rounded-lg border px-3 py-4 text-center text-xs">
                  {t("qrTooLarge")}
                </p>
              )}

              <div className="w-full space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground text-xs font-medium">{t("uriLabel")}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setShowUri((v) => !v)}
                      aria-label={showUri ? t("hideUri") : t("showUri")}
                      title={showUri ? t("hideUri") : t("showUri")}
                    >
                      {showUri ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleCopyUri()}
                      className="gap-1"
                    >
                      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                      {t("copyUri")}
                    </Button>
                  </div>
                </div>
                <p className="bg-muted text-muted-foreground rounded-md px-2.5 py-2 font-mono text-[11px] wrap-anywhere break-all select-text">
                  {showUri ? share.uri : "otpauth://totp/••••••••••••••••••••••••"}
                </p>
              </div>

              <p className="text-muted-foreground text-center text-[11px]">{t("privacyHint")}</p>
            </>
          ) : null}
        </div>

        <DialogFooter className="border-border bg-muted/20 m-0 flex flex-row items-center justify-end gap-2 rounded-none border-t px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

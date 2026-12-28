import { type FormEvent, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  MorphSelect,
  MorphSelectContent,
  MorphSelectItem,
  MorphSelectTrigger,
  MorphSelectValue,
} from "@kumix/ui/motion/select-morph";
import { Button } from "@kumix/ui/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kumix/ui/ui/dialog";
import { Input } from "@kumix/ui/ui/input";
import { Label } from "@kumix/ui/ui/label";
import { accountSecret } from "@/lib/commands";
import { sanitizeSecret } from "@/lib/format";
import { useStore } from "@/stores/app-store";
import type { AccountWithCode } from "@/types";

interface AccountFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: AccountWithCode | null;
}

export function AccountForm({ open, onOpenChange, account }: AccountFormProps) {
  const createAccount = useStore((s) => s.createAccount);
  const updateAccount = useStore((s) => s.updateAccount);
  const moveAccount = useStore((s) => s.moveAccount);
  const workspaces = useStore((s) => s.workspaces);
  const activeWorkspaceId = useStore((s) => s.activeWorkspaceId);
  const t = useTranslations("AccountForm");

  const [issuer, setIssuer] = useState("");
  const [accountName, setAccountName] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [algorithm, setAlgorithm] = useState<"SHA1" | "SHA256" | "SHA512">("SHA1");
  const [digits, setDigits] = useState<"6" | "8">("6");
  const [period, setPeriod] = useState("30");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const isEditing = !!account;

  useEffect(() => {
    setSecret("");
    setShowSecret(false);
    if (open) {
      if (account) {
        setIssuer(account.issuer);
        setAccountName(account.account);
        setWorkspaceId(account.workspace_id);
        setAlgorithm(account.algorithm);
        setDigits(String(account.digits) === "8" ? "8" : "6");
        setPeriod(String(account.period));
      } else {
        setIssuer("");
        setAccountName("");
        setWorkspaceId(activeWorkspaceId ?? "");
        setAlgorithm("SHA1");
        setDigits("6");
        setPeriod("30");
      }
      setShowAdvanced(false);
      setError("");
    }
  }, [open, account, activeWorkspaceId]);

  useEffect(() => {
    if (!open || !account || !showSecret) return;
    let active = true;
    void accountSecret(account.id).then(
      (value) => {
        if (active) setSecret(value);
      },
      () => {
        if (!active) return;
        setShowSecret(false);
        setError(t("secretLoadFailed"));
      },
    );
    return () => {
      active = false;
    };
  }, [open, account, showSecret, t]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanSecret = sanitizeSecret(secret);
    if (!issuer.trim() || (!isEditing && !cleanSecret)) {
      setError(t("issuerSecretRequired"));
      return;
    }

    const parsedPeriod = Number.parseInt(period, 10);
    if (!Number.isFinite(parsedPeriod) || parsedPeriod < 5 || parsedPeriod > 300) {
      setError(t("invalidPeriod"));
      return;
    }

    setLoading(true);
    setError("");
    try {
      if (isEditing && account) {
        await updateAccount(account.id, {
          issuer: issuer.trim(),
          account: accountName.trim(),
          algorithm,
          digits: digits === "8" ? 8 : 6,
          period: parsedPeriod,
        });
        if (workspaceId && workspaceId !== account.workspace_id) {
          await moveAccount(account.id, workspaceId);
        }
      } else {
        await createAccount({
          issuer: issuer.trim(),
          account: accountName.trim(),
          secret: cleanSecret,
          algorithm,
          digits: digits === "8" ? 8 : 6,
          period: parsedPeriod,
        });
      }
      onOpenChange(false);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border max-h-[85vh] max-w-105 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-105">
        <DialogHeader className="border-border border-b px-5 py-4 pr-12">
          <DialogTitle className="text-base font-semibold">
            {isEditing ? t("edit") : t("add")}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
          <div className="max-h-[calc(85vh-8.5rem)] space-y-3 overflow-y-auto overscroll-none px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="issuer">{t("issuer")}</Label>
              <Input
                id="issuer"
                placeholder={t("issuerPlaceholder")}
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="account-name">{t("account")}</Label>
              <Input
                id="account-name"
                placeholder={t("accountPlaceholder")}
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="secret">{isEditing ? t("secretReadonly") : t("secret")}</Label>
              <div className="relative">
                <Input
                  id="secret"
                  type={showSecret ? "text" : "password"}
                  placeholder={isEditing ? "••••••••" : t("secretPlaceholder")}
                  value={secret}
                  onChange={(e) => setSecret(sanitizeSecret(e.target.value))}
                  className="pr-9 font-mono text-sm"
                  disabled={isEditing}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 -translate-y-1/2"
                  aria-label={showSecret ? t("hideSecret") : t("showSecret")}
                  title={showSecret ? t("hideSecret") : t("showSecret")}
                  onClick={() => {
                    if (isEditing) {
                      setSecret("");
                      setError("");
                    }
                    setShowSecret(!showSecret);
                  }}
                >
                  {showSecret ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
              </div>
            </div>

            {isEditing && workspaces.length > 1 && (
              <div className="space-y-1.5">
                <Label>{t("workspace")}</Label>
                <MorphSelect value={workspaceId} onValueChange={(v) => v && setWorkspaceId(v)}>
                  <MorphSelectTrigger>
                    <MorphSelectValue />
                  </MorphSelectTrigger>
                  <MorphSelectContent>
                    {workspaces.map((ws) => (
                      <MorphSelectItem key={ws.id} value={ws.id}>
                        {ws.name}
                      </MorphSelectItem>
                    ))}
                  </MorphSelectContent>
                </MorphSelect>
              </div>
            )}

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
                className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-xs font-medium"
              >
                {showAdvanced ? (
                  <ChevronUp className="size-3.5" />
                ) : (
                  <ChevronDown className="size-3.5" />
                )}
                {t("advancedOptions")}
              </button>

              {showAdvanced && (
                <div className="border-border bg-muted/30 grid grid-cols-3 gap-2 rounded-lg border p-2.5">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("algorithm")}</Label>
                    <MorphSelect
                      value={algorithm}
                      onValueChange={(v) => v && setAlgorithm(v as "SHA1" | "SHA256" | "SHA512")}
                    >
                      <MorphSelectTrigger className="h-8 text-xs">
                        <MorphSelectValue />
                      </MorphSelectTrigger>
                      <MorphSelectContent>
                        <MorphSelectItem value="SHA1">SHA1</MorphSelectItem>
                        <MorphSelectItem value="SHA256">SHA256</MorphSelectItem>
                        <MorphSelectItem value="SHA512">SHA512</MorphSelectItem>
                      </MorphSelectContent>
                    </MorphSelect>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("digits")}</Label>
                    <MorphSelect
                      value={digits}
                      onValueChange={(v) => v && setDigits(v as "6" | "8")}
                    >
                      <MorphSelectTrigger className="h-8 text-xs">
                        <MorphSelectValue />
                      </MorphSelectTrigger>
                      <MorphSelectContent>
                        <MorphSelectItem value="6">6</MorphSelectItem>
                        <MorphSelectItem value="8">8</MorphSelectItem>
                      </MorphSelectContent>
                    </MorphSelect>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="account-period" className="text-xs">
                      {t("period")}
                    </Label>
                    <Input
                      id="account-period"
                      type="number"
                      min={5}
                      max={300}
                      value={period}
                      onChange={(e) => setPeriod(e.target.value)}
                      className="h-8 text-xs tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>

            {error && <p className="text-destructive text-sm">{error}</p>}
          </div>
          <DialogFooter className="border-border bg-muted/20 m-0 flex flex-row items-center justify-end gap-2 rounded-none border-t px-5 py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={loading}>
              {loading ? t("saving") : isEditing ? t("save") : t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

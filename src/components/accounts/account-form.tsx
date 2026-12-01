import { type FormEvent, useEffect, useState } from "react";
import { useTranslations } from "use-intl";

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
  const t = useTranslations("AccountForm");

  const [issuer, setIssuer] = useState("");
  const [accountName, setAccountName] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const isEditing = !!account;

  useEffect(() => {
    if (open) {
      if (account) {
        setIssuer(account.issuer);
        setAccountName(account.account);
        setSecret(account.secret);
      } else {
        setIssuer("");
        setAccountName("");
        setSecret("");
      }
      setError("");
    }
  }, [open, account]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanSecret = sanitizeSecret(secret);
    if (!issuer.trim() || !cleanSecret) {
      setError(t("issuerSecretRequired"));
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (isEditing && account) {
        await updateAccount(account.id, {
          issuer: issuer.trim(),
          account: accountName.trim(),
          secret: cleanSecret,
        });
      } else {
        await createAccount({
          issuer: issuer.trim(),
          account: accountName.trim(),
          secret: cleanSecret,
          algorithm: "SHA1",
          digits: 6,
          period: 30,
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
      <DialogContent className="max-h-[80vh] max-w-105 overflow-y-auto overscroll-none">
        <DialogHeader>
          <DialogTitle>{isEditing ? t("edit") : t("add")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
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
            <Input
              id="secret"
              placeholder={t("secretPlaceholder")}
              value={secret}
              onChange={(e) => setSecret(sanitizeSecret(e.target.value))}
              className="font-mono text-sm"
              disabled={isEditing}
            />
          </div>
          {error && <p className="text-destructive text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? t("saving") : isEditing ? t("save") : t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { type FormEvent, useState } from "react";
import { useTranslations } from "use-intl";

import { toastError, toastInfo, toastSuccess } from "@kumix/ui/custom/toast";
import { Button } from "@kumix/ui/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kumix/ui/ui/dialog";
import { Label } from "@kumix/ui/ui/label";
import { Textarea } from "@kumix/ui/ui/textarea";
import { useStore } from "@/stores/app-store";

interface ImportUriDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImportUriDialog({ open, onOpenChange }: ImportUriDialogProps) {
  const importUri = useStore((s) => s.importUri);
  const t = useTranslations("ImportUri");
  const [uris, setUris] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const lines = uris
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => {
        const lower = l.toLowerCase();
        return lower.startsWith("otpauth://") || lower.startsWith("otpauth-migration://");
      });

    if (lines.length === 0) {
      setError(t("noUri"));
      return;
    }

    setLoading(true);
    setError("");
    let imported = 0;
    let skipped = 0;
    const failedLines: string[] = [];
    const errors: string[] = [];

    for (const uri of lines) {
      try {
        const result = await importUri(uri);
        imported += result.imported;
        skipped += result.skipped;
      } catch (err) {
        failedLines.push(uri);
        errors.push(`${uri.slice(0, 40)}...: ${err}`);
      }
    }

    setLoading(false);

    if (imported > 0) {
      toastSuccess({
        message:
          skipped > 0
            ? t("importedWithSkipped", { imported, skipped })
            : t("imported", { imported }),
      });
      if (errors.length === 0) {
        setError("");
        setUris("");
        onOpenChange(false);
        return;
      }
      setUris(failedLines.join("\n"));
    } else if (errors.length > 0) {
      toastError({ message: t("failed") });
    } else if (skipped > 0) {
      const msg = t("allSkipped", { skipped });
      toastInfo({ message: msg });
      setError(msg);
    }
    if (errors.length > 0) {
      setError(errors.join("\n"));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (loading) return;
        onOpenChange(v);
        if (!v) {
          setUris("");
          setError("");
        }
      }}
    >
      <DialogContent className="border-border max-h-[80vh] max-w-105 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-105">
        <DialogHeader className="border-border border-b px-5 py-4 pr-12">
          <DialogTitle className="text-base font-semibold">{t("title")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
          <div className="max-h-[calc(80vh-8.5rem)] space-y-3 overflow-y-auto overscroll-none px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="import-uri-input">{t("label")}</Label>
              <Textarea
                id="import-uri-input"
                placeholder={t("placeholder")}
                value={uris}
                onChange={(e) => setUris(e.target.value)}
                rows={5}
                className="font-mono text-xs wrap-anywhere break-all"
                autoFocus
              />
            </div>
            {error && <p className="text-destructive text-xs whitespace-pre-wrap">{error}</p>}
          </div>
          <DialogFooter className="border-border bg-muted/20 m-0 flex flex-row items-center justify-end gap-2 rounded-none border-t px-5 py-3">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={loading}>
              {loading ? t("importing") : t("import")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { type FormEvent, useState } from "react";
import { ArrowRight, ChevronDown, Plus, Settings } from "lucide-react";
import { useTranslations } from "use-intl";

import { toastError, toastSuccess } from "@kumix/ui/custom/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kumix/ui/motion/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kumix/ui/motion/tooltip";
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
import { useStore } from "@/stores/app-store";

export function Header() {
  const appT = useTranslations("App");
  const t = useTranslations("Header");
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const workspaces = useStore((s) => s.workspaces);
  const activeWorkspaceId = useStore((s) => s.activeWorkspaceId);
  const setActiveWorkspace = useStore((s) => s.setActiveWorkspace);
  const createWorkspace = useStore((s) => s.createWorkspace);
  const updateAvailable = useStore((s) => s.updateAvailable);
  const updatePendingRestart = useStore((s) => s.updatePendingRestart);
  const installUpdate = useStore((s) => s.installUpdate);
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const [loading, setLoading] = useState(false);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const name = workspaceName.trim();
    if (!name) return;

    setLoading(true);
    try {
      const ws = await createWorkspace(name);
      await setActiveWorkspace(ws.id);
      setWorkspaceName("");
      setDialogOpen(false);
      toastSuccess({ message: t("workspaceCreated") });
    } catch (err) {
      toastError({ message: t("createWorkspaceFailed", { error: String(err) }) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <header className="border-border bg-background/80 flex items-center justify-between border-b px-4 py-3 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-2">
          <img src="/favicon.png" alt={appT("name")} className="size-5 shrink-0" />
          <h1 className="text-sm font-semibold">{appT("name")}</h1>
          <DropdownMenu>
            <DropdownMenuTrigger>
              <button
                type="button"
                className="text-muted-foreground hover:bg-accent hover:text-foreground flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs"
              >
                <span className="truncate">{activeWorkspace?.name ?? "—"}</span>
                <ChevronDown className="size-3 shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              {workspaces.map((ws) => (
                <DropdownMenuItem
                  key={ws.id}
                  onSelect={() => setActiveWorkspace(ws.id)}
                  className={`flex items-center justify-between ${ws.id === activeWorkspaceId ? "bg-accent" : ""}`}
                >
                  <span className="truncate">{ws.name}</span>
                  {ws.account_count !== undefined && (
                    <span className="text-muted-foreground ml-2 font-mono text-xs">
                      {ws.account_count}
                    </span>
                  )}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialogOpen(true)}>
                <Plus className="mr-2 size-3.5" />
                {t("newWorkspace")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex items-center gap-2">
          {updatePendingRestart && updateAvailable && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="default"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => void installUpdate()}
                >
                  {t("restartToUpdate")}
                  <ArrowRight className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {t("restartToUpdateTooltip", { version: updateAvailable })}
              </TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={t("settings")}
                onClick={() => setSettingsOpen(true)}
              >
                <Settings className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("settingsTooltip")}</TooltipContent>
          </Tooltip>
        </div>
      </header>

      {/* New Workspace Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(v) => {
          setDialogOpen(v);
          if (!v) setWorkspaceName("");
        }}
      >
        <DialogContent className="max-w-90">
          <DialogHeader>
            <DialogTitle>{t("newWorkspace")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ws-name">{t("workspaceName")}</Label>
              <Input
                id="ws-name"
                placeholder={t("workspaceNamePlaceholder")}
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                autoFocus
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={!workspaceName.trim() || loading}>
                {loading ? t("creating") : t("create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

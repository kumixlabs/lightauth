import { type FormEvent, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowRight,
  ChevronDown,
  Copy,
  Download,
  EllipsisVertical,
  Info,
  Minus,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Sun,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { toastError, toastInfo, toastSuccess } from "@kumix/ui/custom/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kumix/ui/motion/tooltip";
import { Button } from "@kumix/ui/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kumix/ui/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kumix/ui/ui/dropdown-menu";
import { Input } from "@kumix/ui/ui/input";
import { Label } from "@kumix/ui/ui/label";
import { AboutDialog } from "@/components/settings/about-dialog";
import { useTheme } from "@/hooks/use-theme";
import { isTauri, setMaximizeButtonRect } from "@/lib/tauri";
import { useStore } from "@/stores/app-store";
import type { Theme } from "@/types";

const THEME_CYCLE: Theme[] = ["light", "dark", "system"];
const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor };

const WINDOW_BTN_BASE =
  "text-muted-foreground focus-visible:ring-ring inline-flex h-10 w-11 items-center justify-center transition-colors outline-none focus-visible:ring-2";
const MENU_ITEM_CLASS = "gap-2.5 rounded-lg px-2.5 py-2 [&_svg]:text-muted-foreground";

/**
 * Full-width custom title bar: hosts app branding and workspace switcher on
 * the left, draggable window region in the center, and update CTA, theme
 * switcher, utility menu (`App settings`, `Check updates`, `About app`), plus
 * native-style window controls synced with Windows 11 Snap Layouts on the right.
 */
export function TitleBar({ vaultReady }: { vaultReady: boolean }) {
  const t = useTranslations();
  const desktop = isTauri();
  const { theme, setTheme } = useTheme();
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const workspaces = useStore((s) => s.workspaces);
  const activeWorkspaceId = useStore((s) => s.activeWorkspaceId);
  const setActiveWorkspace = useStore((s) => s.setActiveWorkspace);
  const createWorkspace = useStore((s) => s.createWorkspace);
  const updateAvailable = useStore((s) => s.updateAvailable);
  const updateProgress = useStore((s) => s.updateProgress);
  const updatePendingRestart = useStore((s) => s.updatePendingRestart);
  const updateError = useStore((s) => s.updateError);
  const checkForUpdates = useStore((s) => s.checkForUpdates);
  const downloadUpdate = useStore((s) => s.downloadUpdate);
  const installUpdate = useStore((s) => s.installUpdate);
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);

  const [maximized, setMaximized] = useState(false);
  const [maximizeHovered, setMaximizeHovered] = useState(false);
  const [customWindowControls, setCustomWindowControls] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const maximizeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void getCurrentWindow()
      .isDecorated()
      .then((decorated) => {
        if (active) setCustomWindowControls(!decorated);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [desktop]);

  useEffect(() => {
    if (!customWindowControls) return;
    let active = true;
    const win = getCurrentWindow();

    const syncMaximized = () => {
      void win
        .isMaximized()
        .then((next) => {
          if (active) setMaximized(next);
        })
        .catch(() => {});
    };

    syncMaximized();
    const unlistenResize = win.onResized(syncMaximized);
    const unlistenHover = listen<boolean>("snap-maximize-hover", ({ payload }) => {
      if (active) setMaximizeHovered(Boolean(payload));
    });

    return () => {
      active = false;
      void unlistenResize.then((unlisten) => unlisten()).catch(() => {});
      void unlistenHover.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [customWindowControls]);

  useEffect(() => {
    if (!customWindowControls) return;
    const button = maximizeRef.current;
    if (!button) return;

    const syncRect = () => {
      const box = button.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      void setMaximizeButtonRect({
        left: Math.round(box.left * dpr),
        top: Math.round(box.top * dpr),
        right: Math.round(box.right * dpr),
        bottom: Math.round(box.bottom * dpr),
      });
    };

    syncRect();
    const observer = new ResizeObserver(syncRect);
    observer.observe(button);
    observer.observe(document.documentElement);
    window.addEventListener("resize", syncRect);
    const win = getCurrentWindow();
    const unlistenScale = win.onScaleChanged(syncRect);
    let frame = 0;
    const unlistenResize = win.onResized(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncRect);
    });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", syncRect);
      void unlistenScale.then((unlisten) => unlisten()).catch(() => {});
      void unlistenResize.then((unlisten) => unlisten()).catch(() => {});
      void setMaximizeButtonRect({ left: 0, top: 0, right: 0, bottom: 0 });
    };
  }, [customWindowControls]);

  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
  const ThemeIcon = THEME_ICONS[theme];
  const themeLabel = t(`App.mode.${theme}`);
  const switchLabel = t("App.mode.cycle", {
    current: themeLabel,
    next: t(`App.mode.${nextTheme}`),
  });

  const updateBusy = checking || installing || updateProgress !== null;

  const handleMinimize = () => {
    if (!desktop) return;
    void getCurrentWindow()
      .minimize()
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (!desktop) return;
    void getCurrentWindow()
      .toggleMaximize()
      .catch(() => {});
  };

  const handleClose = () => {
    if (!desktop) return;
    void getCurrentWindow()
      .close()
      .catch(() => {});
  };

  const handleCreateWorkspace = async (e: FormEvent) => {
    e.preventDefault();
    const name = workspaceName.trim();
    if (!name) return;

    setCreatingWorkspace(true);
    try {
      const ws = await createWorkspace(name);
      await setActiveWorkspace(ws.id);
      setWorkspaceName("");
      setDialogOpen(false);
      toastSuccess({ message: t("Header.workspaceCreated") });
    } catch (err) {
      toastError({ message: t("Header.createWorkspaceFailed", { error: String(err) }) });
    } finally {
      setCreatingWorkspace(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (installing) return;
    setInstalling(true);
    try {
      await installUpdate();
      const error = useStore.getState().updateError;
      if (error) {
        toastError({ message: t("Settings.updateFailed", { error }) });
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleUpdateAction = async () => {
    if (!desktop) {
      toastInfo({ message: t("Updater.desktopOnly") });
      return;
    }
    if (updatePendingRestart && updateAvailable) {
      await handleInstallUpdate();
      return;
    }
    if (updateAvailable && !import.meta.env.DEV) {
      await downloadUpdate();
      const { updateError: error, updateUnsupported: unsupported } = useStore.getState();
      if (unsupported) {
        toastInfo({ message: t("Updater.unsupported") });
      } else if (error) {
        toastError({ message: t("Settings.updateFailed", { error }) });
      }
      return;
    }
    setChecking(true);
    try {
      const available = await checkForUpdates();
      const { updateAvailable: version, updateUnsupported: unsupported } = useStore.getState();
      if (available && version) {
        toastInfo({ message: t("Settings.updateAvailable", { version }) });
      } else if (unsupported) {
        toastInfo({
          message: import.meta.env.DEV ? t("Updater.notInPackaged") : t("Updater.unsupported"),
        });
      } else {
        toastSuccess({ message: t("Settings.upToDateStatus") });
      }
    } catch (err) {
      toastError({
        message: t("Settings.checkUpdateFailed"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <header className="border-border bg-muted/60 dark:bg-sidebar relative z-40 flex h-10 w-full shrink-0 items-center justify-between border-b pl-3 select-none">
        {/* Left: App branding + Workspace switcher */}
        <div className="flex min-w-0 items-center gap-1.5">
          <img src="/favicon.png" alt="" className="size-5 shrink-0 rounded" />
          <h1 aria-label={t("App.name")} className="shrink-0 text-sm font-semibold">
            Light<span className="text-primary">Auth</span>
          </h1>
          {vaultReady && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("Header.switchWorkspace")}
                    className="text-muted-foreground hover:text-foreground h-6 max-w-28 min-w-0 shrink gap-1 px-1.5 text-xs font-normal"
                  />
                }
              >
                <span className="truncate">{activeWorkspace?.name ?? "—"}</span>
                <ChevronDown className="size-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                sideOffset={6}
                className="min-w-44 rounded-xl p-1.5"
              >
                {workspaces.map((ws) => (
                  <DropdownMenuItem
                    key={ws.id}
                    onClick={() => void setActiveWorkspace(ws.id)}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-2 ${
                      ws.id === activeWorkspaceId ? "bg-accent" : ""
                    }`}
                  >
                    <span className="truncate">{ws.name}</span>
                    {ws.account_count !== undefined && (
                      <span className="text-muted-foreground ml-2 font-mono text-xs">
                        {ws.account_count}
                      </span>
                    )}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator className="my-1.5" />
                <DropdownMenuItem className={MENU_ITEM_CLASS} onClick={() => setDialogOpen(true)}>
                  <Plus className="size-3.5" />
                  <span>{t("Header.newWorkspace")}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {/* Center: draggable titlebar spacer */}
        <div
          data-tauri-drag-region={customWindowControls || undefined}
          className="h-full min-w-4 flex-1"
        />

        {/* Right: update CTA, theme switcher, utility menu, and window controls */}
        <div
          className={`flex h-full shrink-0 items-center gap-1 ${customWindowControls ? "pr-0" : "pr-2.5"}`}
        >
          <div className={vaultReady ? "flex items-center gap-1" : "hidden"}>
            {updatePendingRestart && updateAvailable ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    disabled={installing}
                    onClick={() => void handleInstallUpdate()}
                    className="max-w-32 rounded-full"
                  >
                    <Sparkles data-icon="inline-start" className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {installing ? t("Settings.updating") : t("Header.restartToUpdate")}
                    </span>
                    {!installing ? (
                      <ArrowRight data-icon="inline-end" className="size-3.5 shrink-0" />
                    ) : null}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {t("Header.restartToUpdateTooltip", { version: updateAvailable })}
                </TooltipContent>
              </Tooltip>
            ) : null}

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={switchLabel}
              title={switchLabel}
              onClick={() => setTheme(nextTheme)}
              className="text-muted-foreground hover:text-foreground"
            >
              <ThemeIcon aria-hidden="true" className="size-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    ref={menuRef}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Header.menu.label")}
                    title={t("Header.menu.label")}
                    className="text-muted-foreground hover:text-foreground relative"
                  />
                }
              >
                <EllipsisVertical aria-hidden="true" className="size-4" />
                {updateAvailable ? (
                  <span
                    aria-hidden="true"
                    className="bg-primary absolute top-1 right-1 size-1.5 rounded-full"
                  />
                ) : null}
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={6}
                className="w-46! rounded-xl p-1.5 shadow-lg"
              >
                <DropdownMenuItem className={MENU_ITEM_CLASS} onClick={() => setSettingsOpen(true)}>
                  <Settings className="size-4" />
                  <span>{t("Header.menu.settings")}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="my-1.5" />
                <DropdownMenuItem
                  className={MENU_ITEM_CLASS}
                  disabled={updateBusy}
                  onClick={() => void handleUpdateAction()}
                >
                  {updatePendingRestart && updateAvailable ? (
                    <ArrowRight className="size-4" />
                  ) : checking || updateProgress ? (
                    <RefreshCw className="size-4 animate-spin" />
                  ) : updateAvailable && !import.meta.env.DEV ? (
                    <Download className="size-4" />
                  ) : (
                    <RefreshCw className="size-4" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {updatePendingRestart && updateAvailable
                      ? t("Header.restartToUpdate")
                      : updateProgress
                        ? t("Settings.updating")
                        : checking
                          ? t("Settings.checking")
                          : updateAvailable && !import.meta.env.DEV
                            ? updateError
                              ? t("Settings.tryAgain")
                              : t("Settings.downloadTo", { version: updateAvailable })
                            : t("Header.menu.checkUpdates")}
                  </span>
                  {updateAvailable ? (
                    <span className="text-primary text-xs font-medium">v{updateAvailable}</span>
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuItem className={MENU_ITEM_CLASS} onClick={() => setAboutOpen(true)}>
                  <Info className="size-4" />
                  <span>{t("Header.menu.about")}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {customWindowControls ? (
            <div className="flex h-full items-center">
              <button
                type="button"
                onClick={handleMinimize}
                aria-label={t("App.window.minimize")}
                title={t("App.window.minimize")}
                className={`${WINDOW_BTN_BASE} hover:bg-foreground/10 hover:text-foreground`}
              >
                <Minus className="size-3.5" />
              </button>
              <button
                ref={maximizeRef}
                type="button"
                onClick={handleToggleMaximize}
                aria-label={maximized ? t("App.window.restore") : t("App.window.maximize")}
                title={maximized ? t("App.window.restore") : t("App.window.maximize")}
                className={`${WINDOW_BTN_BASE} hover:bg-foreground/10 hover:text-foreground ${
                  maximizeHovered ? "bg-foreground/10 text-foreground" : ""
                }`}
              >
                {maximized ? (
                  <Copy className="size-3 -scale-x-100" />
                ) : (
                  <Square className="size-3" />
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label={t("App.window.close")}
                title={t("App.window.close")}
                className={`${WINDOW_BTN_BASE} hover:bg-destructive hover:text-destructive-foreground`}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      </header>

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} returnFocus={menuRef} />

      {/* New Workspace Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(v) => {
          setDialogOpen(v);
          if (!v) setWorkspaceName("");
        }}
      >
        <DialogContent className="border-border max-w-90 gap-0 overflow-hidden rounded-xl p-0 sm:max-w-90">
          <DialogHeader className="border-border border-b px-5 py-4 pr-12">
            <DialogTitle className="text-base font-semibold">
              {t("Header.newWorkspace")}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateWorkspace} className="flex flex-col">
            <div className="space-y-1.5 px-5 py-4">
              <Label htmlFor="ws-name">{t("Header.workspaceName")}</Label>
              <Input
                id="ws-name"
                placeholder={t("Header.workspaceNamePlaceholder")}
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                autoFocus
                required
              />
            </div>
            <DialogFooter className="border-border bg-muted/20 m-0 flex flex-row items-center justify-end gap-2 rounded-none border-t px-5 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                {t("Header.cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={!workspaceName.trim() || creatingWorkspace}>
                {creatingWorkspace ? t("Header.creating") : t("Header.create")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

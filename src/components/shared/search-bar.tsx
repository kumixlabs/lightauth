import { Search, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { Tooltip, TooltipContent, TooltipTrigger } from "@kumix/ui/motion/tooltip";
import { Button } from "@kumix/ui/ui/button";
import { Input } from "@kumix/ui/ui/input";
import { useStore } from "@/stores/app-store";

export function SearchBar() {
  const query = useStore((s) => s.searchQuery);
  const setQuery = useStore((s) => s.setSearchQuery);
  const t = useTranslations("SearchBar");

  return (
    <div className="mx-auto w-full max-w-120 px-3 py-2">
      <div className="relative">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <Input
          id="search-input"
          type="text"
          placeholder={t("placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
          className="h-9 pr-8 pl-8 text-sm"
        />
        {query && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute top-1/2 right-1.5 size-6 -translate-y-1/2"
                aria-label={t("clear")}
                onClick={() => setQuery("")}
              >
                <X className="size-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("clear")}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

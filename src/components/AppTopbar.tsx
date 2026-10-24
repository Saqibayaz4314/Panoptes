"use client";

/**
 * AppTopbar — the dashboard topbar with live global resource search wired
 * to /api/search. Typing debounces into a results dropdown; selecting a
 * result navigates to the VMs/Storage page pre-filtered by that query.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { HardDrive, Loader2, SearchX, Server } from "lucide-react";

import { cn } from "@/lib/utils";
import { apiGet, type SearchHit } from "@/lib/api";
import Topbar from "@/components/layout/Topbar";
import ProviderChip from "@/components/ProviderChip";

interface AppTopbarProps {
  lastSyncedAt?: string | null;
  staleAfterMinutes?: number;
  userName?: string;
  userEmail?: string;
}

export default function AppTopbar({
  lastSyncedAt,
  staleAfterMinutes,
  userName,
  userEmail,
}: AppTopbarProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<SearchHit[] | null>(null);
  const [open, setOpen] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [highlighted, setHighlighted] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const requestIdRef = React.useRef(0);

  // Debounced search.
  React.useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    // Clear the previous results immediately so stale hits never flicker
    // while the debounced request for the new query is in flight.
    setResults(null);
    const handle = setTimeout(async () => {
      const requestId = ++requestIdRef.current;
      try {
        const res = await apiGet<{ results: SearchHit[] }>(
          `/api/search?q=${encodeURIComponent(trimmed)}`
        );
        if (requestId === requestIdRef.current) {
          setResults(res.results);
          setHighlighted(0);
        }
      } catch {
        if (requestId === requestIdRef.current) setResults([]);
      } finally {
        if (requestId === requestIdRef.current) setSearching(false);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query]);

  // Close on outside click.
  React.useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const goTo = (hit: SearchHit) => {
    setOpen(false);
    setQuery("");
    setResults(null);
    router.push(
      `${hit.type === "vm" ? "/vms" : "/storage"}?q=${encodeURIComponent(hit.name)}`
    );
  };

  const showDropdown = open && query.trim() !== "";

  return (
    <div ref={containerRef} className="relative flex w-full items-center">
      <div className="flex w-full">
        <Topbar
          searchValue={query}
          onSearchChange={(value) => {
            setQuery(value);
            setOpen(true);
          }}
          onSearchSubmit={() => {
            // Enter: jump to the highlighted result, or the first one.
            if (results && results.length > 0) {
              goTo(results[Math.min(highlighted, results.length - 1)]);
            }
          }}
          lastSyncedAt={lastSyncedAt}
          staleAfterMinutes={staleAfterMinutes}
          userName={userName}
          userEmail={userEmail}
          className="w-full"
        />
      </div>

      {showDropdown ? (
        <div
          role="listbox"
          aria-label="Search results"
          onKeyDown={(event) => {
            if (!results) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlighted((h) => Math.min(h + 1, results.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlighted((h) => Math.max(h - 1, 0));
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
          className={cn(
            "absolute left-4 top-12 z-50 w-full max-w-md overflow-hidden rounded-lg border border-border bg-popover shadow-popover",
            "lg:left-0"
          )}
        >
          {searching && !results ? (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              Searching…
            </div>
          ) : results && results.length === 0 ? (
            <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground">
              <SearchX aria-hidden="true" className="h-4 w-4" />
              No resources match “{query.trim()}”
            </div>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {(results ?? []).map((hit, index) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === highlighted}
                    onMouseEnter={() => setHighlighted(index)}
                    onClick={() => goTo(hit)}
                    className={cn(
                      "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors",
                      index === highlighted ? "bg-muted" : ""
                    )}
                  >
                    {hit.type === "vm" ? (
                      <Server aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <HardDrive aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{hit.name}</span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">
                        {hit.externalId}
                        {hit.region ? ` · ${hit.region}` : ""}
                      </span>
                    </span>
                    <ProviderChip provider={hit.provider} compact />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

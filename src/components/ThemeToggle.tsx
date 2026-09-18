"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const themeOptions = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const selected = themeOptions.find((option) => option.value === theme) ?? themeOptions[2];
  const Icon = mounted ? selected.icon : Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={!mounted}
          aria-label={mounted ? `Theme: ${selected.label}. Change theme` : "Choose theme (loading)"}
          className={cn("h-9 w-32 shrink-0 gap-2 touch-manipulation", className)}
        >
          <Icon aria-hidden="true" />
          <span>{mounted ? selected.label : "Theme"}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} collisionPadding={12} className="w-44">
        <DropdownMenuLabel>Appearance</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          aria-label="Theme preference"
          value={mounted ? selected.value : undefined}
          onValueChange={(value) => {
            if (themeOptions.some((option) => option.value === value)) setTheme(value);
          }}
        >
          {themeOptions.map(({ value, label, icon: OptionIcon }) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              className="min-h-11 gap-2 touch-manipulation data-[state=checked]:bg-primary/10 data-[state=checked]:font-semibold data-[state=checked]:text-primary"
            >
              <OptionIcon className="h-4 w-4" aria-hidden="true" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

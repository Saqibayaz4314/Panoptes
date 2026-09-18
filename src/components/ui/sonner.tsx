"use client"

import { useEffect, useState, type CSSProperties } from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"
import { cn } from "@/lib/utils"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ className, style, toastOptions, ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  return (
    <Sonner
      theme={mounted && resolvedTheme === "dark" ? "dark" : "light"}
      className={cn("panoptes-toaster toaster group", className)}
      style={{
        "--normal-bg": "hsl(var(--modal))",
        "--normal-bg-hover": "hsl(var(--accent))",
        "--normal-border": "hsl(var(--border))",
        "--normal-border-hover": "hsl(var(--control-border))",
        "--normal-text": "hsl(var(--foreground))",
        "--success-bg": "hsl(var(--success-muted))",
        "--success-border": "hsl(var(--status-success-border))",
        "--success-text": "hsl(var(--success))",
        "--warning-bg": "hsl(var(--warning-muted))",
        "--warning-border": "hsl(var(--status-warning-border))",
        "--warning-text": "hsl(var(--warning))",
        "--error-bg": "hsl(var(--error-muted))",
        "--error-border": "hsl(var(--status-error-border))",
        "--error-text": "hsl(var(--error))",
        "--info-bg": "hsl(var(--info-muted))",
        "--info-border": "hsl(var(--status-info-border))",
        "--info-text": "hsl(var(--info))",
        "--gray2": "hsl(var(--accent))",
        "--gray5": "hsl(var(--control-border))",
        "--gray11": "hsl(var(--muted-foreground))",
        ...style,
      } as CSSProperties}
      toastOptions={{
        ...toastOptions,
        style: {
          boxShadow: "var(--shadow-popover)",
          ...toastOptions?.style,
        },
        classNames: {
          ...toastOptions?.classNames,
          toast: cn("group toast", toastOptions?.classNames?.toast),
        },
      }}
      {...props}
    />
  )
}

export { Toaster }

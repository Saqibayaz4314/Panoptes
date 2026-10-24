"use client";
import * as React from "react";
import { cn } from "@/lib/utils";

type RevealVariant = "up" | "fade" | "zoom" | "left" | "right";

const HIDDEN: Record<RevealVariant, string> = {
  up: "translate-y-6 opacity-0",
  fade: "opacity-0",
  zoom: "scale-[0.97] opacity-0",
  left: "-translate-x-6 opacity-0",
  right: "translate-x-6 opacity-0",
};

/**
 * Lightweight scroll-reveal for the marketing pages: children fade/slide in
 * the first time they enter the viewport. Zero dependencies
 * (IntersectionObserver), renders as any element via `as` so grid/semantic
 * layouts survive, and respects prefers-reduced-motion by showing content
 * immediately.
 */
export default function Reveal({
  as = "div",
  variant = "up",
  delay = 0,
  className,
  children,
}: {
  as?: React.ElementType;
  variant?: RevealVariant;
  /** Transition delay in ms, for stagger effects. */
  delay?: number;
  className?: string;
  children?: React.ReactNode;
}) {
  const ref = React.useRef<HTMLElement | null>(null);
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const Tag = as as React.ElementType;
  return (
    <Tag
      ref={ref as React.Ref<HTMLElement>}
      className={cn(
        "transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none",
        visible ? "translate-x-0 translate-y-0 scale-100 opacity-100" : HIDDEN[variant],
        className,
      )}
      style={{ transitionDelay: visible ? `${delay}ms` : undefined }}
    >
      {children}
    </Tag>
  );
}

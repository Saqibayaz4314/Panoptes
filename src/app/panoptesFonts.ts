import { Inter, JetBrains_Mono } from "next/font/google";

/* One sans family (Inter) for every surface + JetBrains Mono for IDs, logs
   and code. No serif and no display face anywhere (UI-UX-DESIGN.md §3.2). */
export const bodyFont = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const monoFont = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

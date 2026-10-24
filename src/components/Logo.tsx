import Image from "next/image";
import { cn } from "@/lib/utils";

const ALT = "Panoptes - Cloud Management and Operations Platform Logo";

/**
 * Brand mark. Two pre-coloured variants (ink + industrial blue for light
 * surfaces, white + light blue for dark ones) so the mark keeps its contrast
 * in both themes without a flash — the right one is picked with CSS only.
 */
export default function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <>
      <Image
        src="/logo-mark-light.png"
        alt={ALT}
        width={128}
        height={128}
        priority
        className={cn("object-contain dark:hidden", className)}
      />
      <Image
        src="/logo-mark-dark.png"
        alt=""
        aria-hidden="true"
        width={128}
        height={128}
        priority
        className={cn("hidden object-contain dark:block", className)}
      />
    </>
  );
}

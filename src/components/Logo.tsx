import Image from "next/image";
import { cn } from "@/lib/utils";

export default function Logo({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <Image
      src="/logo.png"
      alt="Panoptes - Cloud Management and Operations Platform Logo"
      width={120}
      height={120}
      priority
      className={cn("rounded-md object-cover", className)}
    />
  );
}

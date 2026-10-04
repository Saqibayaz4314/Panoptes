/** Release status is visible on public pages and inside the console. */
export default function BetaBadge() {
  return (
    <div className="pointer-events-none fixed bottom-3 left-3 z-[60] rounded-full border border-amber-400/40 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-amber-200 shadow-lg">
      Panoptes Beta
    </div>
  );
}

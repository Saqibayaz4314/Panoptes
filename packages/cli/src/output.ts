export function clean(value: unknown): string {
  return String(value ?? "-").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "").replace(/[\r\n\t]/g, " ");
}

function scalar(value: unknown): string {
  return clean(typeof value === "object" && value !== null ? JSON.stringify(value) : value);
}

export function render(value: unknown, depth = 0): string {
  if (Array.isArray(value)) {
    if (!value.length) return "No results.\n";
    if (!value.every(row => row && typeof row === "object" && !Array.isArray(row))) return value.map(scalar).join("\n") + "\n";
    const rows = value as Record<string, unknown>[];
    const allKeys = [...new Set(rows.flatMap(row => Object.keys(row)))];
    const priority = ["id", "name", "label", "provider", "region", "status", "severity", "instanceType", "lastSyncedAt"];
    const keys = [...priority.filter(key => allKeys.includes(key)), ...allKeys.filter(key => !priority.includes(key))].slice(0, process.stdout.isTTY && process.stdout.columns < 110 ? 5 : 7);
    const maxWidth = process.stdout.isTTY ? Math.max(10, Math.floor(((process.stdout.columns || 120) - keys.length * 2) / keys.length)) : 36;
    const widths = keys.map(key => Math.min(key === "id" ? Math.max(24, maxWidth) : maxWidth, Math.max(key.length, ...rows.map(row => scalar(row[key]).length))));
    const line = (cells: string[]) => cells.map((cell, index) => {
      const clipped = cell.length > widths[index] ? cell.slice(0, widths[index] - 1) + "…" : cell;
      return clipped.padEnd(widths[index]);
    }).join("  ").trimEnd();
    return [line(keys.map(key => key.toUpperCase())), line(widths.map(width => "-".repeat(width))), ...rows.map(row => line(keys.map(key => scalar(row[key])))), `${rows.length} row(s). Use --json for all fields and full values.`].join("\n") + "\n";
  }
  if (value && typeof value === "object") {
    if (depth > 3) return clean(JSON.stringify(value, null, 2)) + "\n";
    return Object.entries(value).map(([key, item]) => typeof item === "object" && item !== null ? `${clean(key)}:\n${render(item, depth + 1)}` : `${clean(key)}: ${scalar(item)}\n`).join("");
  }
  return scalar(value) + "\n";
}

export function print(value: unknown, json: boolean): void {
  process.stdout.write(json ? JSON.stringify(value) + "\n" : render(value));
}

export function progress(label: string, enabled: boolean): () => void {
  if (!enabled || !process.stderr.isTTY) return () => {};
  let frame = 0;
  let stopped = false;
  const frames = ["|", "/", "-", "\\"];
  const timer = setInterval(() => process.stderr.write(`\r${frames[frame++ % frames.length]} ${clean(label)}...`), 100);
  return () => { if (stopped) return; stopped = true; clearInterval(timer); process.stderr.write("\r\x1b[2K"); };
}

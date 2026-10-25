// ---------------------------------------------------------------------------
// Color support
// ---------------------------------------------------------------------------
// Color is applied only for interactive terminals (never for pipes, files or
// --json) and only when neither --no-color nor NO_COLOR is set. Server data
// is sanitized by clean() BEFORE any local coloring, so remote strings can
// never inject escape sequences. The palette is deliberately soft (pastel
// 256-color codes) so long sessions stay comfortable on the eyes.
let colorsEnabled = false;

export function setColors(enabled: boolean): void {
  colorsEnabled = enabled;
}

function paint(code: string, text: string): string {
  return colorsEnabled ? `\x1b[${code}m${text}\x1b[0m` : text;
}

const SOFT = {
  heading: "38;5;87", // light sky blue
  header: "1;38;5;117", // soft blue, bold
  key: "38;5;110", // slate blue
  dim: "38;5;244", // warm gray
  ok: "38;5;114", // soft green
  warn: "38;5;215", // soft amber
  fail: "38;5;203", // soft coral
  high: "38;5;209", // soft orange
  medium: "38;5;179", // tan
};

export function heading(text: string): string {
  return paint(SOFT.heading, text);
}

export function keyText(text: string): string {
  return paint(SOFT.key, text);
}

export function dim(text: string): string {
  return paint(SOFT.dim, text);
}

function statusColor(value: string): string | undefined {
  const v = value.toLowerCase();
  if (["healthy", "running", "active", "success", "succeeded", "ok", "connected", "online", "resolved", "completed"].includes(v)) return SOFT.ok;
  if (["degraded", "warning", "warn", "pending", "scheduled", "in_progress", "provisioning"].includes(v)) return SOFT.warn;
  if (["unhealthy", "error", "failed", "failure", "down", "offline", "disconnected", "terminated", "crashed", "invalid"].includes(v)) return SOFT.fail;
  if (["stopped", "inactive", "disabled", "dismissed", "expired", "cancelled", "unknown"].includes(v)) return SOFT.dim;
  return undefined;
}

function severityColor(value: string): string | undefined {
  const v = value.toLowerCase();
  if (v === "critical") return SOFT.fail;
  if (v === "high") return SOFT.high;
  if (v === "medium" || v === "moderate") return SOFT.medium;
  if (v === "low" || v === "info" || v === "informational") return SOFT.dim;
  return undefined;
}

function cellColor(key: string, value: string): string | undefined {
  const k = key.toLowerCase();
  if (k === "severity" || k === "risk") return severityColor(value);
  if (k === "status" || k === "state" || k === "health" || k === "phase") return statusColor(value);
  return undefined;
}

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
    // Cells are padded FIRST, then decorated, so escape codes never skew alignment.
    const line = (cells: string[], decorate?: (cell: string, index: number) => string) => {
      const padded = cells.map((cell, index) => {
        const clipped = cell.length > widths[index] ? cell.slice(0, widths[index] - 1) + "…" : cell;
        return clipped.padEnd(widths[index]);
      });
      return padded.map((cell, index) => (decorate ? decorate(cell, index) : cell)).join("  ").trimEnd();
    };
    const header = line(keys.map(key => key.toUpperCase()), cell => paint(SOFT.header, cell));
    const divider = line(widths.map(width => "-".repeat(width)), cell => paint(SOFT.dim, cell));
    const body = rows.map(row => line(keys.map(key => scalar(row[key])), (cell, index) => {
      const code = cellColor(keys[index], scalar(row[keys[index]]));
      return code ? paint(code, cell) : cell;
    }));
    return [header, divider, ...body, dim(`${rows.length} row(s). Use --json for all fields and full values.`)].join("\n") + "\n";
  }
  if (value && typeof value === "object") {
    if (depth > 3) return clean(JSON.stringify(value, null, 2)) + "\n";
    return Object.entries(value).map(([key, item]) => typeof item === "object" && item !== null ? `${keyText(clean(key))}:\n${render(item, depth + 1)}` : `${keyText(clean(key))}: ${scalar(item)}\n`).join("");
  }
  return scalar(value) + "\n";
}

export function print(value: unknown, json: boolean): void {
  process.stdout.write(json ? JSON.stringify(value) + "\n" : render(value));
}

/** Short status line (login/logout etc.) — tinted by kind, written directly. */
export function note(kind: "success" | "warn" | "error", message: string): void {
  const code = kind === "success" ? SOFT.ok : kind === "warn" ? SOFT.warn : SOFT.fail;
  process.stdout.write(paint(code, clean(message)) + "\n");
}

/** Terminal error footer used by bin.ts; honors the active color mode. */
export function fatal(message: string, exitCode: number): void {
  process.stderr.write(`${paint(SOFT.fail, "pnpt:")} ${clean(message)}\n`);
  process.exitCode = exitCode;
}

export function progress(label: string, enabled: boolean): () => void {
  if (!enabled || !process.stderr.isTTY) return () => {};
  let frame = 0;
  let stopped = false;
  const frames = ["|", "/", "-", "\\"];
  const timer = setInterval(() => process.stderr.write(`\r${paint(SOFT.heading, `${frames[frame++ % frames.length]} ${clean(label)}...`)}`), 100);
  return () => { if (stopped) return; stopped = true; clearInterval(timer); process.stderr.write("\r\x1b[2K"); };
}

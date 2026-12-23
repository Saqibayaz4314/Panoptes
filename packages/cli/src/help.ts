import { COMMANDS, type Command } from "./commands.js";
import { CliError } from "./config.js";
import { dim, heading, keyText } from "./output.js";

const local = [
  ["register", "Show browser signup instructions"],
  ["login", "Sign in with email and hidden password"],
  ["logout", "Sign out; --local clears only this machine"],
  ["profile", "List saved server profiles"],
  ["profile set NAME --server URL", "Save a server profile"],
  ["profile use NAME", "Select the default profile"],
];

export function helpText(words: string[], cloud?: string): string {
  const prefix = words.join(" ");
  const matching = COMMANDS.filter(command => (!cloud || command.query?.provider || command.body?.provider?.choices?.includes(cloud) || command.resourceType === "vm") && (command.name === prefix || command.name.startsWith(prefix ? prefix + " " : "")));
  const locals = cloud ? [] : local.filter(([name]) => !prefix || name === prefix || name.startsWith(prefix + " "));
  if (!matching.length && !locals.length) throw new CliError("Unknown command. Run pnpt --help for available commands.");
  const lines = [heading(`Panoptes${cloud ? ` · ${cloud.toUpperCase()}` : ""}`), ""];
  for (const [name, description] of locals) lines.push(`  ${keyText(name.padEnd(38))} ${description}`);
  for (const command of matching) lines.push(`  ${keyText((command.name + (command.args?.length ? " " + command.args.map(arg => arg.toUpperCase()).join(" ") : "")).padEnd(38))} ${command.description}`);
  const exact = matching.find(command => command.name === prefix);
  if (exact) lines.push("", ...commandOptions(exact), "", `Example: ${exact.example || example(exact, cloud)}`);
  lines.push("", dim("Global: --server URL  --profile NAME  --json / --output json  --timeout MS"), dim("        --yes  --non-interactive  --no-color  --help / -h"), "Exports: --file PATH [--overwrite] (required for export commands)", "", "Examples:", "  pnpt status --server http://127.0.0.1:3000", "  pnpt register", "  pnpt login", "  pnpt aws vm list", "  pnpt digitalocean vm list", "  pnpt security findings --severity critical", "  pnpt vm start --help", "", "Provider prefixes: aws / azure / gcp / digitalocean / hetzner / linode on", "VM/storage, accounts list/connect, and commands with a provider filter.", "aws s3 is an alias for aws storage.", "Use Panoptes IDs from list output. Data reflects the latest completed sync.", "Aliases: health = status; profiles = profile; iac states = iac.");
  if (prefix === "login") lines.push("", "Login asks for email and hidden password; --email EMAIL is optional. When a", "saved session already exists, login exits without prompting; run pnpt logout", "first to switch accounts. New here? Run pnpt register for browser signup.", "CI may use PANOPTES_EMAIL and PANOPTES_PASSWORD with --non-interactive.", "Password is never saved. Windows sessions use DPAPI; Unix sessions use owner-only files.");
  return lines.join("\n") + "\n";
}

function commandOptions(command: Command): string[] {
  return Object.entries({ ...command.query, ...command.body }).map(([name, field]) => `  --${name} VALUE${field.required ? " (required)" : ""}${field.choices ? `: ${field.choices.join(" | ")}` : field.type ? `: ${field.type}` : ""}`);
}

function example(command: Command, cloud?: string): string {
  const flags = Object.entries(command.body || {}).filter(([, field]) => field.required).map(([name, field]) => `--${name} ${field.choices?.[0] || (field.type === "number" ? "1" : field.type === "boolean" ? "true" : field.type?.endsWith("file") ? "input.json" : "VALUE")}`);
  return ["pnpt", cloud, command.name, ...(command.args || []).map(arg => arg.toUpperCase()), ...flags, command.download ? "--file report.csv" : ""].filter(Boolean).join(" ");
}

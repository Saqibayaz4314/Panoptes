import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export const DEFAULT_SERVER_URL = "https://app.panoptes.software";

export function resolveServer(explicit: unknown, environment: string | undefined, profile: string | undefined): string {
  return serverUrl(String(explicit || environment || profile || DEFAULT_SERVER_URL));
}

export interface Config {
  current?: string;
  profiles: Record<string, { server: string }>;
}

export class CliError extends Error {
  constructor(message: string, public exitCode = 2) {
    super(message);
  }
}

export function serverUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new CliError("Server must be a valid absolute URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new CliError("Use HTTPS, or HTTP on localhost for development.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new CliError("Server URL must not contain credentials, query parameters or a fragment.");
  }
  return url.toString().replace(/\/+$/, "");
}

export function configPath(): string {
  return join(process.env.PANOPTES_CONFIG_DIR || join(homedir(), ".panoptes"), "config.json");
}

export function profileName(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value) || ["constructor", "prototype", "__proto__"].includes(value)) {
    throw new CliError("Profile names must be 1-64 letters, digits, hyphens or underscores, starting with a letter or digit.");
  }
  return value;
}

export async function readConfig(): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(configPath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { profiles: {} };
    throw new CliError("Cannot read CLI configuration.", 1);
  }
  try {
    const config = JSON.parse(raw) as Config;
    if (!config || typeof config.profiles !== "object" || !config.profiles || Array.isArray(config.profiles)) throw new Error();
    for (const [name, profile] of Object.entries(config.profiles)) {
      profileName(name);
      if (!profile || typeof profile.server !== "string") throw new Error();
      serverUrl(profile.server);
    }
    if (config.current !== undefined && (typeof config.current !== "string" || !Object.hasOwn(config.profiles, config.current))) throw new Error();
    return config;
  } catch {
    throw new CliError("Invalid CLI configuration. Repair config.json before continuing.", 2);
  }
}

export async function saveConfig(config: Config): Promise<void> {
  const target = configPath();
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const temporary = `${target}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  await rename(temporary, target);
}

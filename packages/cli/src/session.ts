import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { chmod, lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { configPath, CliError } from "./config.js";

export interface StoredSession {
  server: string;
  expires: string;
  cookies: Record<string, string>;
  email?: string;
}

function sessionPath(server: string): string {
  return join(dirname(configPath()), "sessions", createHash("sha256").update(server).digest("hex") + ".json");
}

async function windowsProtect(value: string, decrypt: boolean): Promise<string> {
  const script = decrypt
    ? "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Out.Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))"
    : "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $bytes=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))";
  return new Promise((resolve, reject) => {
    const executable = join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const child = spawn(executable, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let result = "";
    const timer = setTimeout(() => { child.kill(); reject(new CliError("Windows credential protection timed out.", 1)); }, 15000);
    child.stdout.on("data", chunk => { result += chunk; });
    child.stderr.resume();
    child.on("error", () => { clearTimeout(timer); reject(new CliError("Windows credential protection is unavailable.", 1)); });
    child.stdin.on("error", () => {});
    child.on("close", code => { clearTimeout(timer); code === 0 ? resolve(result) : reject(new CliError("Cannot protect/read the saved session for this Windows user.", 1)); });
    child.stdin.end(value);
  });
}

export async function loadSession(server: string): Promise<StoredSession | undefined> {
  const target = sessionPath(server);
  try {
    const metadata = await lstat(target);
    if (!metadata.isFile() || (process.platform !== "win32" && (metadata.mode & 0o077) !== 0)) throw new CliError("Session file permissions are unsafe. Remove it and log in again.", 3);
    const envelope = JSON.parse(await readFile(target, "utf8"));
    const session: StoredSession = envelope.format === "dpapi" ? JSON.parse(await windowsProtect(envelope.data, true)) : envelope.data;
    if (process.platform === "win32" && envelope.format !== "dpapi") throw new Error();
    if (!session || session.server !== server || !Number.isFinite(Date.parse(session.expires)) || Date.parse(session.expires) <= Date.now()) return undefined;
    if (session.email !== undefined && (typeof session.email !== "string" || session.email.length > 254)) throw new Error();
    if (!session.cookies || typeof session.cookies !== "object" || Array.isArray(session.cookies)) throw new Error();
    for (const [name, value] of Object.entries(session.cookies)) {
      if (!/^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/.test(name) || typeof value !== "string" || !/^[A-Za-z0-9._~-]+$/.test(value)) throw new Error();
    }
    return session;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    if (error instanceof CliError) throw error;
    throw new CliError("Saved session is unreadable. Run pnpt logout --local, then login.", 3);
  }
}

export async function storeSession(session: StoredSession): Promise<void> {
  const target = sessionPath(session.server);
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") await chmod(dirname(target), 0o700);
  const envelope = process.platform === "win32"
    ? { format: "dpapi", data: await windowsProtect(JSON.stringify(session), false) }
    : { format: "user-file", data: session };
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(envelope), { mode: 0o600, flag: "wx" });
    await rename(temporary, target);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

export async function removeSession(server: string): Promise<void> {
  await unlink(sessionPath(server)).catch(error => { if (error.code !== "ENOENT") throw error; });
}

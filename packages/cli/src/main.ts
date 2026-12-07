import { open, readFile, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { Client } from "./client.js";
import { COMMANDS, GLOBAL_OPTIONS, normalizeWords, type Command, type Field } from "./commands.js";
import { CliError, profileName, readConfig, resolveServer, saveConfig, serverUrl } from "./config.js";
import { helpText } from "./help.js";
import { clean, dim, heading, keyText, note, print, progress, setColors } from "./output.js";
import { confirm, prompt } from "./prompt.js";
import { loadSession } from "./session.js";

type Values = Record<string, string | boolean | undefined>;
const stringOptions = new Set(["server", "profile", "output", "timeout", "file", "email", ...COMMANDS.flatMap(command => Object.keys({ ...command.query, ...command.body }))]);
const booleanOptions = ["help", "version", "yes", "json", "non-interactive", "no-color", "overwrite", "local"];

export async function convert(value: string, field: Field, name: string): Promise<unknown> {
  if (field.type === "list") {
    const items = value.split(",").map(item => item.trim()).filter(Boolean);
    if (!items.length) throw new CliError(`--${name} cannot be empty.`);
    if (field.choices && items.some(item => !field.choices!.includes(item))) throw new CliError(`--${name} items must be one of: ${field.choices.join(", ")}.`);
    return items;
  }
  if (field.choices && !field.choices.includes(value)) throw new CliError(`--${name} must be one of: ${field.choices.join(", ")}.`);
  if (field.type === "number") {
    if (!value.trim() || !Number.isFinite(Number(value))) throw new CliError(`--${name} needs a finite number.`);
    if (["page", "limit", "months", "replicas", "trial-days", "max-uses", "expires-in"].includes(name) && (!Number.isInteger(Number(value)) || Number(value) < (name === "replicas" ? 0 : 1))) throw new CliError(`--${name} needs a whole number ${name === "replicas" ? "at least zero" : "greater than zero"}.`);
    if (name === "replicas" && Number(value) > 20) throw new CliError("--replicas cannot exceed 20 on this backend.");
    return Number(value);
  }
  if (field.type === "boolean") {
    if (value !== "true" && value !== "false") throw new CliError(`--${name} must be true or false.`);
    return value === "true";
  }
  if (field.type === "json-file" || field.type === "text-file") {
    try {
      if ((await stat(value)).size > 5 * 1024 * 1024) throw new CliError(`--${name} file exceeds 5 MB.`);
      const contents = await readFile(value, "utf8");
      return field.type === "json-file" ? JSON.parse(contents) : contents.trim();
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError(`Cannot read --${name}; check the file path and format.`);
    }
  }
  if (!value.trim()) throw new CliError(`--${name} cannot be empty.`);
  return value;
}

export async function buildRequest(command: Command, args: string[], values: Values): Promise<{ path: string; body: Record<string, unknown> }> {
  if (args.length !== (command.args?.length || 0)) throw new CliError(`Usage: pnpt ${command.name} ${(command.args || []).map(arg => arg.toUpperCase()).join(" ")}. See --help.`);
  const positional = Object.fromEntries((command.args || []).map((name, index) => [name, args[index]]));
  let path = command.path.replace(/:([a-z]+)/g, (_, name: string) => {
    const value = positional[name];
    if (!value || value === "." || value === "..") throw new CliError(`Invalid ${name}.`);
    return encodeURIComponent(value);
  });
  const query = new URLSearchParams(command.fixedQuery);
  const body = { ...command.fixedBody };
  for (const [destination, fields] of [["query", command.query], ["body", command.body]] as const) {
    for (const [name, field] of Object.entries(fields || {})) {
      const value = values[name] ?? positional[name];
      if (value === undefined) {
        if (field.required) throw new CliError(`Missing --${name}. Run pnpt ${command.name} --help.`);
        continue;
      }
      const converted = await convert(String(value), field, name);
      if (destination === "query") query.set(field.key, String(converted));
      else body[field.key] = converted;
    }
  }
  if (command.method === "PATCH" && !Object.keys(body).length) throw new CliError("Provide at least one field to update. See --help.");
  if (command.name === "accounts connect" && body.provider === "gcp" && body.credentials && typeof body.credentials === "object" && "private_key" in body.credentials) {
    body.credentials = { serviceAccountJson: JSON.stringify(body.credentials) };
  }
  if (query.size) path += `?${query}`;
  return { path, body };
}

async function verifyProviderVm(client: Client, id: string, cloud: string): Promise<void> {
  for (let page = 1; page <= 10000; page++) {
    const { data } = await client.request(`/resources?type=vm&provider=${cloud}&limit=200&page=${page}`);
    if (!Array.isArray(data.items)) throw new CliError("Invalid inventory response; no action was taken.", 5);
    if (data.items.some((item: any) => item.id === id && item.provider === cloud && item.type === "vm")) return;
    if (!data.items.length || page >= Number(data.totalPages)) break;
  }
  throw new CliError(`VM ID is not in the selected ${cloud} inventory. Run pnpt ${cloud} vm list. No action was taken.`, 4);
}

export async function main(): Promise<void> {
  const options: Record<string, { type: "string" | "boolean"; short?: string }> = {};
  for (const name of stringOptions) options[name] = { type: "string" };
  for (const name of booleanOptions) options[name] = { type: "boolean" };
  options.help.short = "h";
  options.version.short = "v";
  let values: Values;
  let positionals: string[];
  try {
    const parsed = parseArgs({ allowPositionals: true, options });
    values = parsed.values as Values;
    positionals = parsed.positionals;
  } catch {
    throw new CliError("Invalid option or missing value. Run pnpt --help; use --COMMAND-FLAG VALUE.");
  }
  const json = Boolean(values.json || values.output === "json");
  if (values.output && !["json", "text"].includes(String(values.output))) throw new CliError("--output must be text or json.");
  setColors(!json && process.stdout.isTTY && !values["no-color"] && !process.env.NO_COLOR);
  if (values.version) {
    const metadata = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
    print(json ? { version: metadata.version } : metadata.version, json);
    return;
  }
  if (positionals[0] === "help") { values.help = true; positionals.shift(); }
  const normalized = normalizeWords(positionals);
  const words = normalized.words;
  if (values.help || !words.length) {
    const help = helpText(words, normalized.provider);
    if (json) print({ help }, true); else process.stdout.write(help);
    return;
  }
  const noninteractive = Boolean(values["non-interactive"]);
  const command = COMMANDS.find(candidate => candidate.name.split(" ").every((part, index) => part === words[index]));
  const local = ["profile", "register", "login", "logout"].includes(words[0]);
  if (!local && !command) {
    const help = helpText(words, normalized.provider);
    if (json) print({ help }, true); else process.stdout.write(help);
    return;
  }
  const allowed = new Set([...GLOBAL_OPTIONS, ...(command ? Object.keys({ ...command.query, ...command.body }) : words[0] === "login" ? ["email"] : words[0] === "logout" ? ["local"] : [])]);
  for (const name of Object.keys(values)) if (!allowed.has(name)) throw new CliError(`--${name} is not supported here. Run pnpt ${command?.name || words[0]} --help.`);
  if ((values.file || values.overwrite) && !command?.download) throw new CliError("--file/--overwrite apply only to export commands.");
  if (normalized.provider) {
    if (!command || (!command.query?.provider && !command.body?.provider?.choices?.includes(normalized.provider) && command.resourceType !== "vm")) throw new CliError("This command cannot be scoped by provider. Use its unprefixed command and an exact resource/account ID.");
    if (values.provider && values.provider !== normalized.provider) throw new CliError("Conflicting provider prefix and --provider value.");
    if (command.resourceType !== "vm") values.provider = normalized.provider;
  }
  const config = await readConfig();
  if (words[0] === "profile") {
    const [, action = "list", name] = words;
    if (action === "list" && words.length <= 2 && !values.server) print(config, json);
    else if (action === "set" && words.length === 3 && typeof values.server === "string") {
      config.profiles[profileName(name)] = { server: serverUrl(values.server) };
      config.current ??= name;
      await saveConfig(config);
      print({ profile: name, server: config.profiles[name].server }, json);
    } else if (action === "use" && words.length === 3 && !values.server) {
      if (!Object.hasOwn(config.profiles, profileName(name))) throw new CliError("Profile does not exist. Run pnpt profile.");
      config.current = name;
      await saveConfig(config);
      print({ current: name }, json);
    } else throw new CliError("Use profile, profile set NAME --server URL, or profile use NAME.");
    return;
  }
  const selected = String(values.profile || process.env.PANOPTES_PROFILE || config.current || "");
  if (selected && !Object.hasOwn(config.profiles, selected)) throw new CliError("Selected profile does not exist. Use profile set NAME --server URL first.");
  const server = resolveServer(values.server, process.env.PANOPTES_SERVER, selected ? config.profiles[selected].server : undefined);
  const timeout = Number(values.timeout ?? "30000");
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300000) throw new CliError("Timeout must be an integer from 1 to 300000 milliseconds.");
  const client = new Client(server, timeout);
  if (words[0] === "login") {
    if (words.length !== 1) throw new CliError("Use pnpt login [--server URL].");
    const existing = await loadSession(server).catch(() => undefined);
    if (existing) {
      if (json) print({ message: `Already signed in${existing.email ? ` as ${existing.email}` : ""}. Run pnpt logout first to switch accounts.` }, true);
      else note("success", `Already signed in${existing.email ? ` as ${existing.email}` : ""}. Run pnpt whoami to confirm; pnpt logout first to switch accounts.`);
      return;
    }
    let email = String(values.email || process.env.PANOPTES_EMAIL || "");
    let password = process.env.PANOPTES_PASSWORD || "";
    if ((!email || !password) && noninteractive) throw new CliError("Noninteractive login needs PANOPTES_EMAIL and PANOPTES_PASSWORD.", 6);
    if (!json && !email) process.stdout.write(dim(`New to Panoptes? Create an account at ${server}/register.\n`));
    if (!email) email = await prompt("Email");
    if (!password) password = await prompt("Password (hidden)", true);
    if (!email.trim() || !password) throw new CliError("Email and password are required.");
    const stop = progress("Signing in", !json && !values["no-color"]);
    let result: unknown;
    try { result = await client.login(email.trim(), password); } finally { password = ""; stop(); }
    if (!selected && !config.current) {
      config.profiles.default = { server };
      config.current = "default";
      await saveConfig(config);
    }
    if (json) print(result, true);
    else note("success", `Logged in successfully as ${email.trim()}.`);
    return;
  }
  if (words[0] === "logout") {
    if (words.length !== 1) throw new CliError("Use pnpt logout [--local].");
    if (!(await loadSession(server).catch(() => undefined))) {
      if (json) print({ message: "No saved session on this machine." }, true);
      else note("success", "No saved session on this machine.");
      return;
    }
    await client.logout(Boolean(values.local));
    if (json) print({ message: "Local session cleared. Existing copies of JWT sessions expire according to the server policy." }, true);
    else note("success", "Local session cleared. Existing copies of JWT sessions expire according to the server policy.");
    return;
  }
  if (words[0] === "register") {
    if (words.length !== 1) throw new CliError("Use pnpt register.");
    if (json) print({ message: `Create an account at ${server}/register, then run pnpt login.` }, true);
    else {
      const lines = [heading(clean("register")), "", "Panoptes accounts are created in the browser:", "", `  ${keyText(`${server}/register`)}`, "", "Then come back and sign in:", "", `  ${keyText("pnpt login")}`, "", dim("Prefer the CLI? pnpt account register works too (invitation tokens supported).")];
      process.stdout.write(lines.join("\n") + "\n");
    }
    return;
  }
  if (!command) throw new CliError("Unknown command. Run pnpt --help.");
  const args = words.slice(command.name.split(" ").length);
  const request = await buildRequest(command, args, values);
  if (command.download && !values.file) throw new CliError("Choose an export destination with --file PATH.");
  if (!command.public) await client.load();
  if (normalized.provider && command.resourceType === "vm") await verifyProviderVm(client, args[0], normalized.provider);
  if (command.confirm) await confirm(`${command.description}\nServer: ${server}\nTarget: ${args.join(" / ") || "current organization"}`, Boolean(values.yes), noninteractive);
  if (command.name === "account password") {
    if (noninteractive) throw new CliError("Password changes require an interactive terminal.", 6);
    request.body.currentPassword = await prompt("Current password (hidden)", true);
    request.body.newPassword = await prompt("New password (hidden)", true);
    if (request.body.newPassword !== await prompt("Confirm new password (hidden)", true)) throw new CliError("New passwords do not match.");
  }
  if (["account register", "account reset-password"].includes(command.name)) {
    if (noninteractive) throw new CliError("Setting a new password requires an interactive terminal.", 6);
    request.body.password = await prompt("New password (hidden)", true);
    if (request.body.password !== await prompt("Confirm new password (hidden)", true)) throw new CliError("New passwords do not match.");
  }
  if (["account 2fa enable", "account 2fa disable"].includes(command.name)) {
    if (noninteractive) throw new CliError("Two-factor enrollment changes require an interactive code.", 6);
    request.body.code = await prompt("Authenticator code (hidden)", true);
  }
  let otp: string | undefined;
  if (command.twoFactor) {
    const { data } = await client.request("/settings/two-factor");
    if (typeof data?.enabled !== "boolean") throw new CliError("Cannot verify two-factor settings; no action was taken.", 5);
    if (data.enabled === true || data.twoFactorEnabled === true) {
      if (noninteractive) throw new CliError("This action requires an interactive authenticator code. --yes cannot bypass 2FA.", 6);
      otp = await prompt("Authenticator code (hidden)", true);
      if (!/^\d{6}$/.test(otp)) throw new CliError("Enter a six-digit authenticator code.");
    }
  }
  const stop = progress(command.description, !json && !values["no-color"]);
  try {
    const { response, data } = await client.request(request.path, { method: command.method, body: command.method === "GET" ? undefined : request.body, otp, download: command.download, allowError: command.name === "status" });
    if (command.download) {
      const destination = String(values.file);
      if (!response.body) throw new CliError("Export returned an empty body.", 5);
      const handle = await open(destination, values.overwrite ? "w" : "wx", 0o600).catch(() => { throw new CliError("Cannot create export file. Check directory/permissions; use --overwrite only to replace an existing file."); });
      try { await pipeline(Readable.fromWeb(response.body as any), handle.createWriteStream()); }
      catch { throw new CliError("Export interrupted; the destination may contain a partial file.", 5); }
      finally { await handle.close(); }
      stop();
      print({ file: destination, contentType: response.headers.get("content-type"), capped: response.headers.get("x-export-capped") === "true" }, json);
      return;
    }
    if (command.name === "status") {
      if (!data || !["healthy", "degraded", "unhealthy"].includes(data.status)) throw new CliError(`Invalid health response (HTTP ${response.status}).`, 5);
      if (!response.ok || data.status !== "healthy") process.exitCode = 5;
    }
    if (command.name === "whoami" && !data.user?.userId) throw new CliError("Session expired. Run pnpt login.", 3);
    let result = command.select ? data[command.select] : data;
    if (command.providerFilter && values.provider) {
      if (!Array.isArray(data[command.providerFilter])) throw new CliError("Unexpected account list response.", 5);
      result = { ...data, [command.providerFilter]: data[command.providerFilter].filter((row: any) => row.provider === values.provider) };
    }
    stop();
    if (!json && process.stdout.isTTY && !values["no-color"] && !process.env.NO_COLOR) process.stdout.write(`${heading(clean(command.name))}\n\n`);
    if (!json && command.name === "k8s logs" && typeof data.logs === "string") process.stdout.write(data.logs.split("\n").map((line: string) => clean(line)).join("\n") + "\n");
    else print(result, json);
  } finally { stop(); }
}

import { CliError } from "./config.js";
import { loadSession, removeSession, storeSession } from "./session.js";

export class ApiError extends CliError {
  constructor(message: string, public status: number, public payload: unknown) {
    super(message, status === 401 ? 3 : status === 429 ? 7 : status === 402 || status === 403 ? 4 : status >= 500 ? 5 : 2);
  }
}

export class Client {
  cookies: Record<string, string> = {};
  expires = "";
  authenticated = false;
  constructor(public server: string, public timeout: number) {}

  async load(): Promise<void> {
    const stored = await loadSession(this.server);
    if (!stored) throw new CliError("Not signed in, or session expired. Run pnpt login.", 3);
    this.cookies = stored.cookies;
    this.expires = stored.expires;
    this.authenticated = true;
  }

  async save(email?: string): Promise<void> {
    const cookies = Object.fromEntries(Object.entries(this.cookies).filter(([name]) => /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/.test(name)));
    if (Object.keys(cookies).length === 0) throw new CliError("Login did not produce a session. Check your server configuration.", 3);
    await storeSession({ server: this.server, expires: this.expires, cookies, email });
  }

  async request(path: string, options: { method?: string; body?: unknown; form?: URLSearchParams; otp?: string; download?: boolean; allowError?: boolean } = {}): Promise<{ response: Response; data: any }> {
    const headers = new Headers({ Accept: options.download ? "*/*" : "application/json", Origin: new URL(this.server).origin });
    if (Object.keys(this.cookies).length) headers.set("Cookie", Object.entries(this.cookies).map(([name, value]) => `${name}=${value}`).join("; "));
    if (options.otp) headers.set("x-2fa-code", options.otp);
    let body: string | undefined;
    if (options.form) {
      headers.set("Content-Type", "application/x-www-form-urlencoded");
      body = options.form.toString();
    } else if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.body);
    }
    let response: Response;
    let data: unknown;
    try {
      response = await fetch(`${this.server}/api${path}`, { method: options.method || "GET", headers, body, redirect: "manual", signal: AbortSignal.timeout(this.timeout) });
      if (response.status >= 300 && response.status < 400) throw new CliError("Server redirected the request. Check --server; redirects are not followed with credentials.", 5);
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(";", 1)[0];
        const separator = pair.indexOf("=");
        const name = pair.slice(0, separator);
        const value = pair.slice(separator + 1);
        if (!/^(?:(?:__Secure-|__Host-)?next-auth\.)/.test(name)) continue;
        if (!value || /max-age=0(?:;|$)/i.test(cookie)) delete this.cookies[name];
        else this.cookies[name] = value;
      }
      if (options.download && response.ok) return { response, data: undefined };
      const text = await response.text();
      data = text ? JSON.parse(text) : {};
    } catch (error) {
      if (error instanceof CliError) throw error;
      throw new CliError("Request failed or response was not JSON. Check the server/network. For a write, inspect its state before retrying.", 5);
    }
    if (!response.ok && !options.allowError) {
      const payload = data as { error?: unknown; message?: unknown };
      const message = typeof payload?.error === "string" ? payload.error : typeof payload?.message === "string" ? payload.message : `Request failed (HTTP ${response.status}).`;
      const hint = response.status === 401 ? " Run pnpt login." : response.status === 429 ? ` Retry after ${response.headers.get("retry-after") || "the server cooldown"} seconds.` : "";
      throw new ApiError(message + hint, response.status, data);
    }
    return { response, data };
  }

  async login(email: string, password: string): Promise<unknown> {
    this.cookies = {};
    const csrf = await this.request("/auth/csrf");
    if (typeof csrf.data.csrfToken !== "string") throw new CliError("Server did not return a login challenge.", 3);
    const result = await this.request("/auth/callback/credentials", {
      method: "POST",
      form: new URLSearchParams({ csrfToken: csrf.data.csrfToken, email, password, json: "true", callbackUrl: this.server }),
      allowError: true,
    });
    if (!result.response.ok || (typeof result.data.url === "string" && new URL(result.data.url, this.server).searchParams.has("error"))) throw new CliError(`Login failed. Check email/password, or wait if the account is locked. Google-only accounts need a password-enabled account. No account? Register at ${this.server}/register.`, 3);
    const { data } = await this.request("/auth/session");
    if (!data.user?.userId || !data.user?.organizationId || !Number.isFinite(Date.parse(data.expires))) throw new CliError("Login did not return an organization session.", 3);
    this.expires = data.expires;
    this.authenticated = true;
    await this.save(typeof data.user?.email === "string" ? data.user.email : undefined);
    return { user: data.user, expires: data.expires };
  }

  async logout(local: boolean): Promise<void> {
    if (!local) {
      await this.load();
      const csrf = await this.request("/auth/csrf");
      if (typeof csrf.data.csrfToken !== "string") throw new CliError("Server did not return a logout challenge. Use logout --local to clear this machine.", 3);
      await this.request("/auth/signout", { method: "POST", form: new URLSearchParams({ csrfToken: csrf.data.csrfToken, json: "true", callbackUrl: this.server }) });
    }
    await removeSession(this.server);
  }
}

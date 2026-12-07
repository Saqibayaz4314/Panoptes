/**
 * Provider registry — the single dispatch point for turning a stored
 * cloudAccounts document into a live CloudProvider instance.
 *
 * Rule: mock accounts never touch the vault. Live accounts have their
 * encryptedCredentials decrypted HERE and only here, then passed into the
 * provider constructor as a plain context object.
 */

import type { CloudAccountHydrated } from "@/models/CloudAccount";
import { decryptJSON } from "@/lib/crypto";
import { AwsProvider } from "./aws";
import { AzureProvider } from "./azure";
import { DigitalOceanProvider } from "./digitalocean";
import { GcpProvider } from "./gcp";
import { HetznerProvider } from "./hetzner";
import { LinodeProvider } from "./linode";
import { MockProvider } from "./mock";
import type { CloudAccountContext, CloudProvider } from "./types";

/**
 * Build a provider directly from an explicit context (used when connecting
 * an account — before any document exists — to run testConnection()).
 */
export function buildProvider(ctx: CloudAccountContext): CloudProvider {
  if (ctx.isMock) {
    return new MockProvider(ctx);
  }

  switch (ctx.provider) {
    case "aws":
      return new AwsProvider(ctx);
    case "gcp":
      return new GcpProvider(ctx);
    case "azure":
      return new AzureProvider(ctx);
    case "digitalocean":
      return new DigitalOceanProvider(ctx);
    case "hetzner":
      return new HetznerProvider(ctx);
    case "linode":
      return new LinodeProvider(ctx);
    case "k8s":
      // Kubernetes workloads use their own registry (src/lib/k8s/provider.ts)
      // — they are owned by k8sClusters, never by cloudAccounts.
      throw new Error(
        'k8s is not a cloud-account provider — use getK8sProvider() from "@/lib/k8s/provider"'
      );
    default: {
      const exhaustive: never = ctx.provider;
      throw new Error(`Unknown cloud provider: ${String(exhaustive)}`);
    }
  }
}

/**
 * Resolve the provider for a stored cloud account document.
 *
 * IMPORTANT: for live (non-mock) accounts the caller MUST have fetched the
 * document with `.select("+encryptedCredentials")` — the field is select:false
 * by default and is never needed (or exposed) anywhere else.
 */
export function getProvider(account: CloudAccountHydrated): CloudProvider {
  const baseCtx: Omit<CloudAccountContext, "credentials" | "isMock"> = {
    accountId: String(account._id),
    provider: account.provider,
    label: account.label ?? "",
    region: account.region ?? undefined,
  };

  if (account.isMock) {
    return new MockProvider({ ...baseCtx, isMock: true, credentials: {} });
  }

  if (!account.encryptedCredentials) {
    throw new Error(
      `Cloud account ${baseCtx.accountId} has no stored credentials. ` +
        "Re-authenticate the account in Settings, and ensure the query used " +
        '.select("+encryptedCredentials").'
    );
  }

  const credentials = decryptJSON(account.encryptedCredentials) as Record<
    string,
    unknown
  >;

  return buildProvider({ ...baseCtx, isMock: false, credentials });
}

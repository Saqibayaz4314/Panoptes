/** Read-only, offline audit probes. Run: node_modules/.bin/tsx docs/audit-2026-10-04/probes.ts */
import { validateKubeconfig, parseQuantity } from '../../src/lib/k8s/normalize';
import { canApprove } from '../../src/lib/approval/engine';
import { detectIdleResources } from '../../src/lib/optimization/idleDetector';
import { parseTfState } from '../../src/lib/drift/parser';
import { compareStateToResources } from '../../src/lib/drift/comparator';
import User from '../../src/models/User';
import Organization from '../../src/models/Organization';
import { KubeConfig, CoreV1Api } from '@kubernetes/client-node';

const print = (name: string, actual: unknown) => console.log(JSON.stringify({ name, actual }));
const config = {
  apiVersion: 'v1', kind: 'Config',
  clusters: [{ name: 'audit', cluster: { server: 'https://127.0.0.1:1' } }],
  contexts: [{ name: 'audit', context: { cluster: 'audit', user: 'audit' } }],
  'current-context': 'audit',
  users: [{ name: 'audit', user: { exec: { command: 'AUDIT_NEVER_EXECUTED', apiVersion: 'client.authentication.k8s.io/v1' } } }],
};
// Only parse and construct the client. Never authenticate, spawn a command, or send a request.
print('kubeconfig_exec_accepted', validateKubeconfig(JSON.stringify(config)));
const kc = new KubeConfig();
kc.loadFromString(JSON.stringify(config));
const client = kc.makeApiClient(CoreV1Api);
print('k8s_client_basePath', { value: (client as unknown as { basePath?: string }).basePath ?? null });
print('cpu_250000000n_millicores_expected_250', parseQuantity('250000000n', 'cpu'));
print('owner_can_approve', canApprove('owner', 'owner-a', 'member-b'));
print('admin_can_self_approve', canApprove('admin', 'admin-a', 'admin-a'));
const now = new Date('2026-10-04T00:00:00Z');
const idle = detectIdleResources([{
  _id: 'audit-vm', cloudAccountId: 'audit-account', type: 'vm', provider: 'aws',
  externalId: 'audit-vm', name: 'just-started-vm', status: 'running',
  instanceType: 't3.medium', tags: [], lastSyncedAt: now,
}], now);
print('fresh_vm_idle_evidence', idle.map(r => ({ title: r.title, idleDays: r.metadata.idleDays })));
for (const [name, model] of [['User', User], ['Organization', Organization]] as const) {
  print(`${name}_deletion_schema`, {
    deletionScheduledAt: 'deletionScheduledAt' in model.schema.paths,
    deletionReason: 'deletionReason' in model.schema.paths,
  });
}
const state = parseTfState({ version: 4, resources: [
  { mode: 'data', type: 'aws_ami', name: 'example', instances: [{ attributes: { id: 'ami-data-source' } }] },
  { mode: 'managed', type: 'aws_vpc', name: 'example', instances: [{ attributes: { id: 'vpc-not-in-inventory' } }] },
] });
print('unsupported_or_data_resources_drift', state.ok ? compareStateToResources(state.entries, []) : state);

/** Local-only integration audit. Requires the isolated audit server and MongoDB.
 * Never point this at a customer database. This script creates disposable fixtures.
 */
import mongoose from 'mongoose';
import { encode } from 'next-auth/jwt';
import { randomUUID } from 'node:crypto';
const base = 'http://127.0.0.1:3104';
const uri = 'mongodb://127.0.0.1:27028/panoptes_audit_20261004';
const secret = 'audit-only-local-session-secret-20261004';
const out = (name, actual) => console.log(JSON.stringify({ name, actual }));
await mongoose.connect(uri);
const db = mongoose.connection.db;
const id = () => new mongoose.Types.ObjectId();
const orgA = id(), orgB = id(), owner = id(), viewer = id(), accountA = id(), accountB = id();
const marker = randomUUID().slice(0, 8);
await db.collection('organizations').insertMany([
  { _id: orgA, name: 'Audit A', slug: `audit-a-${marker}`, ownerId: owner, plan: 'free' },
  { _id: orgB, name: 'Audit B', slug: `audit-b-${marker}`, ownerId: id(), plan: 'free' },
]);
await db.collection('users').insertMany([
  { _id: owner, name: 'Audit Owner', email: `owner-${marker}@example.invalid`, organizationId: orgA, role: 'owner', twoFactorEnabled: false },
  { _id: viewer, name: 'Audit Viewer', email: `viewer-${marker}@example.invalid`, organizationId: orgA, role: 'viewer', twoFactorEnabled: false },
]);
await db.collection('cloudaccounts').insertMany([
  { _id: accountA, organizationId: orgA, userId: owner, provider: 'aws', label: 'Audit A', isMock: true, status: 'connected' },
  { _id: accountB, organizationId: orgB, userId: id(), provider: 'aws', label: 'Audit B', isMock: true, status: 'connected' },
]);
await db.collection('driftfindings').insertMany([
  { iacStateId: id(), cloudAccountId: accountA, resourceExternalId: `OWN-${marker}`, driftType: 'unmanaged', status: 'open', detectedAt: new Date() },
  { iacStateId: id(), cloudAccountId: accountB, resourceExternalId: `FOREIGN-${marker}`, driftType: 'unmanaged', status: 'open', detectedAt: new Date() },
]);
await db.collection('resources').insertMany([
  { cloudAccountId: accountA, externalId: `OWN-${marker}`, name: `OWN-${marker}`, type: 'vm', provider: 'aws', status: 'running' },
  { cloudAccountId: accountB, externalId: `FOREIGN-${marker}`, name: `FOREIGN-${marker}`, type: 'vm', provider: 'aws', status: 'running' },
]);
const cookieFor = async (uid, role) => `next-auth.session-token=${await encode({ secret, token: { userId: String(uid), organizationId: String(orgA), role, email: `${role}@example.invalid` }, maxAge: 3600 })}`;
const ownerCookie = await cookieFor(owner, 'owner');
const viewerCookie = await cookieFor(viewer, 'viewer');
async function call(path, { cookie = ownerCookie, method = 'GET', body } = {}) {
  const res = await fetch(base + path, { method, headers: { Cookie: cookie, Origin: base, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = null; }
  return { status: res.status, text, data, cache: res.headers.get('cache-control') };
}
try {
  const unauth = await call('/api/resources', { cookie: '' });
  out('anonymous_resources', { status: unauth.status });
  const resources = await call('/api/resources');
  out('resource_tenant_isolation', { status: resources.status, ownPresent: resources.text.includes(`OWN-${marker}`), foreignPresent: resources.text.includes(`FOREIGN-${marker}`), cache: resources.cache });
  const drift = await call('/api/iac-drift/export');
  out('drift_export_tenant_isolation', { status: drift.status, ownPresent: drift.text.includes(`OWN-${marker}`), foreignPresent: drift.text.includes(`FOREIGN-${marker}`) });
  const slack = await call('/api/slack', { cookie: viewerCookie, method: 'POST', body: { webhookUrl: 'http://127.0.0.1:9/audit-unused', channelName: 'Audit only; no delivery' } });
  out('viewer_slack_create', { status: slack.status, created: Boolean(slack.data?.integration?._id) });
  if (slack.data?.integration?._id) {
    const removed = await call(`/api/slack/${slack.data.integration._id}`, { cookie: viewerCookie, method: 'DELETE' });
    out('viewer_slack_delete', { status: removed.status });
  }
  const blocked = await call('/api/cloud-accounts', { cookie: viewerCookie, method: 'POST', body: { provider: 'gcp', label: 'Viewer should not create', isMock: true } });
  out('viewer_cloud_create', { status: blocked.status });
  const cap = await call('/api/cloud-accounts', { method: 'POST', body: { provider: 'gcp', label: 'Second free account', isMock: true } });
  out('free_second_account', { status: cap.status, error: cap.data?.error });
  const health = await call('/api/health', { cookie: '' });
  out('health_contract', { status: health.status, value: health.data?.status, topLevelProcessingTime: health.data?.processingTimeMs ?? null, nestedProcessingTime: health.data?.metrics?.processingTimeMs });
  const deletion = await call('/api/account/data', { method: 'DELETE', body: { scope: 'user', reason: 'Isolated local audit only' } });
  const after = await db.collection('users').findOne({ _id: owner });
  out('deletion_persistence', { status: deletion.status, reportedSuccess: deletion.data?.success, scheduledFieldPersisted: Boolean(after?.deletionScheduledAt) });
  const req = await call('/api/action-requests', { method: 'POST', body: { actionType: 'vm_stop', cloudAccountId: String(accountA), reason: 'Local audit request only', payload: { externalId: `OWN-${marker}` } } });
  out('action_create', { status: req.status, storedStatus: req.data?.actionRequest?.status, risk: req.data?.actionRequest?.risk, riskLevel: req.data?.actionRequest?.riskLevel ?? null });
  if (req.data?.actionRequest?._id) {
    const requestId = req.data.actionRequest._id;
    const approve = await call(`/api/action-requests/${requestId}`, { method: 'PATCH', body: { status: 'approved' } });
    out('owner_approval', { status: approve.status, error: approve.data?.error });
    const uiApprove = await call(`/api/action-requests/${requestId}/execute`, { method: 'POST', body: {} });
    out('ui_approve_request_contract', { status: uiApprove.status, error: uiApprove.data?.error });
    const uiReject = await call(`/api/action-requests/${requestId}`, { method: 'POST', body: { status: 'rejected' } });
    out('ui_reject_request_contract', { status: uiReject.status });
  }
} finally {
  await mongoose.disconnect();
}

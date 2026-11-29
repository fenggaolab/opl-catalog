#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalogIndex, canonicalJson } from './build-index.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { index } = buildCatalogIndex(repoRoot);

assert.equal(index.schema_version, 'opl_software_catalog_index.v1');
assert.equal(index.catalog_id, 'public-registry:opl');

const referencedPayloads = new Set();
for (const entry of index.packages) {
  assert.notEqual(entry.package_id, 'opl-channel-weixin', 'opl-channel-weixin is a native Studio DSH plugin, not a catalog package');
  assert.notEqual(entry.package_id, 'opl-link-desktop-connector', 'opl-link-desktop-connector is retired and must not appear in the catalog');
  assert.notEqual(entry.package_id, 'opl-relay', 'opl-relay is retired and must not appear in the catalog');
  assert.match(entry.manifest_sha256, /^sha256:[0-9a-f]{64}$/);
  assert.match(entry.manifest.source_repo ?? '', /^https:\/\/github\.com\/[^/]+\/[^/]+\.git$/, `${entry.package_id} must declare a canonical GitHub source_repo`);
  const publicationRef = entry.manifest.codex_surface?.configured_codex_plugin_carrier?.publication_ref;
  if (publicationRef) {
    assert.ok(publicationRef.startsWith('ghcr.io/') && publicationRef.includes(`/${entry.package_id}:`), `${entry.package_id} publication_ref must target its own package ID`);
  }
  if (entry.payload_path) {
    assert.equal(entry.payload_path, `packages/payloads/${entry.package_id}-${entry.version}.json`, `${entry.package_id} payload_path must match version`);
    assert.match(entry.payload_sha256, /^sha256:[0-9a-f]{64}$/);
    referencedPayloads.add(entry.payload_path);
  }
  const v2PayloadRef = entry.manifest?.v2_release?.payload_manifest_ref;
  if (v2PayloadRef) {
    const v2PayloadPath = `packages/${v2PayloadRef}`;
    assert.ok(fs.existsSync(path.join(repoRoot, v2PayloadPath)), `${entry.package_id} v2_release payload is missing: ${v2PayloadPath}`);
    referencedPayloads.add(v2PayloadPath);
  }
  assert.match(entry.allowlist_sha256, /^sha256:[0-9a-f]{64}$/);
}

const payloadsDir = path.join(repoRoot, 'packages', 'payloads');
const diskPayloads = fs.existsSync(payloadsDir)
  ? fs.readdirSync(payloadsDir).filter((name) => name.endsWith('.json')).sort().map((name) => `packages/payloads/${name}`)
  : [];
assert.deepEqual(
  diskPayloads,
  [...referencedPayloads].sort(),
  'packages/payloads/ must match active v1 and v2_release payload references 1:1 (no orphaned payloads)',
);

const allowlistsDir = path.join(repoRoot, 'allowlists');
const diskAllowlists = fs.readdirSync(allowlistsDir).filter((name) => name.endsWith('.json')).sort();
assert.deepEqual(
  diskAllowlists,
  index.packages.map((entry) => `${entry.package_id}.json`).sort(),
  'allowlists/ must match packages/ 1:1',
);

const indexPath = path.join(repoRoot, 'catalog-index.json');
assert.ok(fs.existsSync(indexPath), 'catalog-index.json is missing; run node scripts/build-index.mjs');
const actual = fs.readFileSync(indexPath, 'utf8');
const expected = canonicalJson(index);
assert.equal(actual, expected, 'catalog-index.json is out of date; run node scripts/build-index.mjs');

console.log(`Catalog validation passed: ${index.package_count} packages`, index.counts_by_category);

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

const cdWorkflow = readFileSync(resolve(process.cwd(), ".github/workflows/cd.yml"), "utf8");
const ciWorkflow = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const packageMetadata = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8"));
const trustedRepository = new URL(packageMetadata.repository.url.replace(/^git\+/u, ""))
  .pathname.slice(1).replace(/\.git$/u, "");

test("uses exact-main hosted OIDC publication without write tokens", () => {
  assert.match(cdWorkflow, /runs-on: ubuntu-latest/u);
  assert.match(cdWorkflow, /environment: production/u);
  assert.match(cdWorkflow, /id-token: write/u);
  assert.match(cdWorkflow, /Enforce exact-main successful CI/u);
  assert.match(cdWorkflow, /refs\/remotes\/origin\/main/u);
  assert.match(cdWorkflow, /-f branch=main/u);
  assert.match(cdWorkflow, /-f event=push/u);
  assert.match(cdWorkflow, /-f head_sha="\$\{EXPECTED_SHA\}"/u);
  assert.match(cdWorkflow, /conclusion == "success"/u);
  assert.match(cdWorkflow, /Verify release runtime/u);
  assert.match(cdWorkflow, /ACTUAL_NODE%%\.\*/u);
  assert.match(cdWorkflow, /"11\.5\.1"/u);
  assert.match(cdWorkflow, /--provenance/u);
  assert.doesNotMatch(cdWorkflow, /NPM_TOKEN|NODE_AUTH_TOKEN/u);
});

test("runs CI only on approved self-hosted capacity for trusted branch events", () => {
  assert.match(ciWorkflow, /workflow_dispatch:/u);
  assert.match(ciWorkflow, /push:\s*\n\s+branches: \["\*\*"\]/u);
  assert.equal(ciWorkflow.match(/group: Public CI - Quarantined/gu)?.length, 2);
  assert.equal(ciWorkflow.match(/labels: \[self-hosted, Linux, X64\]/gu)?.length, 2);
  assert.equal(ciWorkflow.match(/persist-credentials: false/gu)?.length, 2);
  assert.equal(ciWorkflow.match(/timeout-minutes: (?:10|15)/gu)?.length, 2);
  assert.doesNotMatch(ciWorkflow, /\n\s+cache:\s*["']?npm["']?/u);
  assert.equal(ciWorkflow.match(/package-manager-cache: false/gu)?.length, 2);
  assert.doesNotMatch(ciWorkflow, /pull_request|ubuntu-|windows-|macos-|fromJSON\(|inputs\./u);
});

const guards = [...ciWorkflow.matchAll(/^ {4}if: \$\{\{ (.+) \}\}$/gmu)].map((match) => match[1]);
const scenarios = [
  ["main push", "push", trustedRepository, "branch", true],
  ["manual branch validation", "workflow_dispatch", trustedRepository, "branch", true],
  ["same-repository pull request", "pull_request", trustedRepository, "branch", false],
  ["fork pull request", "pull_request", "fork/gpu-physics", "branch", false],
  ["privileged pull request", "pull_request_target", trustedRepository, "branch", false],
  ["fork push", "push", "fork/gpu-physics", "branch", false],
  ["tag push", "push", trustedRepository, "tag", false],
  ["manual tag validation", "workflow_dispatch", trustedRepository, "tag", false],
];

for (const [name, event_name, repository, ref_type, allowed] of scenarios) {
  test(`CI admission: ${name}`, () => {
    assert.equal(guards.length, 2, "every CI job needs an admission guard");
    for (const guard of guards) {
      const github = {
        event_name,
        repository,
        ref_type,
        event: { pull_request: { head: { repo: { full_name: repository } } } },
      };
      assert.equal(runInNewContext(guard, { github }, { timeout: 100 }), allowed);
    }
  });
}

test("documents the scheduling boundary and keeps publication admission independent", () => {
  const readme = readFileSync(resolve(process.cwd(), "README.md"), "utf8");
  assert.match(readme, /Public CI - Quarantined/u);
  assert.match(readme, /trusted-publisher binding is verified/u);
  assert.match(ciWorkflow, /Enforce line coverage >= 80%/u);
  assert.match(ciWorkflow, /Verify public artifact integrity/u);
  assert.doesNotMatch(ciWorkflow, /id-token: write|environment: production/u);
});

test("uploads only the mandatory lcov through the approved standalone Codecov action", () => {
  const upload = ciWorkflow.match(/ {6}- name: Upload coverage to Codecov\n([\s\S]*?)\n {2}# BEGIN PLASIUS PUBLIC ARTIFACT INTEGRITY JOB/u);
  assert.ok(upload);
  assert.ok(ciWorkflow.indexOf("Enforce line coverage >= 80%") < upload.index);
  assert.match(upload[1], /continue-on-error: true/u);
  assert.match(upload[1], /uses: codecov\/codecov-action@b9fd7d16f6d7d1b5d2bec1a2887e65ceed900238/u);
  assert.match(upload[1], /token: \$\{\{ secrets.CODECOV_TOKEN \}\}/u);
  assert.match(upload[1], /files: \$\{\{ env.LCOV_FILE \}\}/u);
  assert.match(upload[1], /disable_search: true/u);
  assert.match(upload[1], /disable_safe_directory: true/u);
  assert.match(upload[1], /flags: unittests/u);
  assert.match(upload[1], /fail_ci_if_error: true/u);
  assert.match(upload[1], /slug: \$\{\{ github.repository \}\}/u);
  assert.doesNotMatch(ciWorkflow, /python3 -m pip|codecovcli --verbose|skip_validation: true/u);
  assert.match(ciWorkflow, /awk -v pct="\$PCT" 'BEGIN\{exit\(pct >= 80 \? 0 : 1\)\}'/u);
  assert.doesNotMatch(cdWorkflow, /skip_validation: true/u);
});

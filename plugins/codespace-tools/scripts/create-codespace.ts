#!/usr/bin/env npx tsx
/**
 * Creates a GitHub Codespace for a given repo.
 *
 * Usage: npx tsx create-codespace.ts <owner/repo> [branch]
 *
 * Automatically:
 *  - Queries available machines and picks the best one (prebuild > smallest)
 *  - Queries devcontainers and uses it if there's exactly one
 *  - Creates the codespace with all required flags
 *  - Polls until Available (5 min timeout)
 *
 * Always outputs JSON to stdout, always exits 0.
 */
import { execSync } from "child_process";

function exec(cmd: string): string | null {
  try {
    return execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

function output(data: Record<string, unknown>): void {
  console.log(JSON.stringify(data, null, 2));
}

function main() {
  const repo = process.argv[2];
  const branch = process.argv[3] || "main";

  if (!repo) {
    output({ ok: false, error: "Usage: create-codespace <owner/repo> [branch]" });
    return;
  }

  // Query available machines
  const machinesJson = exec(`gh api repos/${repo}/codespaces/machines`);
  if (!machinesJson) {
    output({ ok: false, error: `Could not query machines for ${repo}. Check that the repo exists and you have access.` });
    return;
  }

  let machines: { name: string; display_name: string; cpus: number; prebuild_availability: string }[];
  try {
    machines = JSON.parse(machinesJson).machines || [];
  } catch {
    output({ ok: false, error: "Failed to parse machines response" });
    return;
  }

  if (machines.length === 0) {
    output({ ok: false, error: `No machine types available for ${repo}` });
    return;
  }

  // Pick best machine: prefer prebuild-ready, then smallest CPU count
  const sorted = [...machines].sort((a, b) => {
    const aPre = a.prebuild_availability === "ready" ? 0 : 1;
    const bPre = b.prebuild_availability === "ready" ? 0 : 1;
    if (aPre !== bPre) return aPre - bPre;
    return a.cpus - b.cpus;
  });
  const machine = sorted[0];

  // Query devcontainers
  let devcontainerPath: string | undefined;
  const devcontainersJson = exec(`gh api repos/${repo}/codespaces/devcontainers`);
  if (devcontainersJson) {
    try {
      const devcontainers = JSON.parse(devcontainersJson).devcontainers || [];
      if (devcontainers.length === 1) {
        devcontainerPath = devcontainers[0].path;
      }
    } catch { /* ignore */ }
  }

  // Build command
  const args = ["gh", "codespace", "create", "--repo", repo, "--branch", branch, "--machine", machine.name];
  if (devcontainerPath) {
    args.push("--devcontainer-path", devcontainerPath);
  }

  // Create
  let codespaceName: string;
  try {
    codespaceName = execSync(args.join(" "), { encoding: "utf-8" }).trim();
  } catch (err: any) {
    output({
      ok: false,
      error: "gh codespace create failed",
      details: err.stderr?.trim() || err.message,
      command: args.join(" "),
    });
    return;
  }

  // Poll for Available
  const timeout = 5 * 60 * 1000;
  const start = Date.now();
  let state = "Unknown";

  while (Date.now() - start < timeout) {
    state = exec(`gh codespace view --codespace ${codespaceName} --json state --jq '.state'`) || "Unknown";
    if (state === "Available") break;
    execSync("sleep 5");
  }

  output({
    ok: true,
    codespaceName,
    state,
    repo,
    branch,
    machine: machine.name,
    machineDisplay: machine.display_name,
    devcontainerPath: devcontainerPath || null,
    timedOut: state !== "Available",
  });
}

main();

#!/usr/bin/env npx tsx
/**
 * Creates a GitHub Codespace for a given repo.
 *
 * Usage: npx tsx create-codespace.ts --repo <owner/repo> [options]
 *
 * Options:
 *   --repo <owner/repo>          Required. GitHub repository.
 *   --branch <branch>            Branch name (default: auto-detect or "main").
 *   --machine <machine-name>     Machine type (default: auto-pick prebuild-ready + smallest).
 *   --devcontainer-path <path>   Devcontainer config path (default: auto-detect if only one).
 *   --location <location>        Region: EastUs, WestUs2, WestEurope, SouthEastAsia.
 *   --display-name <name>        Display name for the codespace.
 *
 * Automatically:
 *  - Queries available machines and picks the best one if not specified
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

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && i + 1 < argv.length) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const repo = args["repo"];

  if (!repo) {
    output({ ok: false, error: "Usage: create-codespace --repo <owner/repo> [--branch <branch>] [--machine <name>] [--devcontainer-path <path>] [--location <loc>] [--display-name <name>]" });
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

  // Resolve machine
  let machine: typeof machines[0];
  if (args["machine"]) {
    const found = machines.find(m => m.name === args["machine"]);
    if (!found) {
      output({
        ok: false,
        error: `Machine "${args["machine"]}" is not available for ${repo}`,
        availableMachines: machines.map(m => ({ name: m.name, displayName: m.display_name, prebuild: m.prebuild_availability === "ready" })),
      });
      return;
    }
    machine = found;
  } else {
    // Auto-pick: prefer prebuild-ready, then smallest CPU count
    const sorted = [...machines].sort((a, b) => {
      const aPre = a.prebuild_availability === "ready" ? 0 : 1;
      const bPre = b.prebuild_availability === "ready" ? 0 : 1;
      if (aPre !== bPre) return aPre - bPre;
      return a.cpus - b.cpus;
    });
    machine = sorted[0];
  }

  // Resolve branch
  const branch = args["branch"] || "main";

  // Resolve devcontainer
  let devcontainerPath = args["devcontainer-path"];
  if (!devcontainerPath) {
    const devcontainersJson = exec(`gh api repos/${repo}/codespaces/devcontainers`);
    if (devcontainersJson) {
      try {
        const devcontainers = JSON.parse(devcontainersJson).devcontainers || [];
        if (devcontainers.length === 1) {
          devcontainerPath = devcontainers[0].path;
        }
      } catch { /* ignore */ }
    }
  }

  // Build command
  const ghArgs = ["gh", "codespace", "create", "--repo", repo, "--branch", branch, "--machine", machine.name];
  if (devcontainerPath) {
    ghArgs.push("--devcontainer-path", devcontainerPath);
  }
  if (args["location"]) {
    ghArgs.push("--location", args["location"]);
  }
  if (args["display-name"]) {
    ghArgs.push("--display-name", args["display-name"]);
  }

  // Create
  let codespaceName: string;
  try {
    codespaceName = execSync(ghArgs.join(" "), { encoding: "utf-8" }).trim();
  } catch (err: any) {
    output({
      ok: false,
      error: "gh codespace create failed",
      details: err.stderr?.trim() || err.message,
      command: ghArgs.join(" "),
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

#!/usr/bin/env node
/**
 * Creates a GitHub Codespace for a given repo.
 *
 * Usage: node create-codespace.mjs --repo <owner/repo> [options]
 *
 * Options:
 *   --repo <owner/repo>          Required (unless --profile provides it).
 *   --branch <branch>            Branch name (default: "main").
 *   --machine <machine-name>     Machine type (default: auto-pick prebuild-ready + largest).
 *   --devcontainer-path <path>   Devcontainer config path (default: auto-detect if only one).
 *   --location <location>        Region: EastUs, WestUs2, WestEurope, SouthEastAsia.
 *   --display-name <name>        Display name for the codespace.
 *   --profile <name>             Load saved profile as defaults. Explicit flags override profile values.
 *   --save-as <name>             Save the resolved config as a profile for next time.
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { fileURLToPath } from "url";
import { homedir } from "os";

// Find the nearest .claude ancestor directory from the script's location.
// This makes profile storage follow the install context:
//   ~/.claude/plugins/codespace-tools/scripts/ → ~/.claude/memory/
//   <repo>/.claude/plugins/codespace-tools/scripts/ → <repo>/.claude/memory/
function findClaudeDir() {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (dir !== dirname(dir)) {
    if (basename(dir) === ".claude") return dir;
    dir = dirname(dir);
  }
  // Fallback: personal .claude directory
  return join(homedir(), ".claude");
}

const PROFILES_PATH = join(findClaudeDir(), "memory", "codespace-profiles.json");

function loadProfiles() {
  if (!existsSync(PROFILES_PATH)) return {};
  try { return JSON.parse(readFileSync(PROFILES_PATH, "utf-8")); } catch { return {}; }
}

function saveProfile(name, profile) {
  const dir = dirname(PROFILES_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const profiles = loadProfiles();
  profiles[name] = profile;
  writeFileSync(PROFILES_PATH, JSON.stringify(profiles, null, 2) + "\n");
}

function exec(cmd) {
  try {
    return execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

function output(data) {
  console.log(JSON.stringify(data, null, 2));
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--") && i + 1 < argv.length) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

function main() {
  const explicit = parseArgs(process.argv.slice(2));

  // Load profile as base, then override with explicit flags
  let args = {};
  if (explicit["profile"]) {
    const profiles = loadProfiles();
    const profile = profiles[explicit["profile"]];
    if (!profile) {
      output({ ok: false, error: `Profile "${explicit["profile"]}" not found`, availableProfiles: Object.keys(profiles) });
      return;
    }
    for (const [k, v] of Object.entries(profile)) {
      if (v) args[k] = v;
    }
  }
  // Explicit flags override profile values
  for (const [k, v] of Object.entries(explicit)) {
    if (k !== "profile" && k !== "save-as") args[k] = v;
  }

  const repo = args["repo"];
  if (!repo) {
    output({ ok: false, error: "Usage: node create-codespace.mjs --repo <owner/repo> [--profile <name>] [--save-as <name>] [--branch <branch>] [--machine <name>] [--devcontainer-path <path>] [--location <loc>] [--display-name <name>]" });
    return;
  }

  // Query available machines
  const machinesJson = exec(`gh api repos/${repo}/codespaces/machines`);
  if (!machinesJson) {
    output({ ok: false, error: `Could not query machines for ${repo}. Check that the repo exists and you have access.` });
    return;
  }

  let machines;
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
  let machine;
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
    // Auto-pick: prefer prebuild-ready, then largest CPU count
    const sorted = [...machines].sort((a, b) => {
      const aPre = a.prebuild_availability === "ready" ? 0 : 1;
      const bPre = b.prebuild_availability === "ready" ? 0 : 1;
      if (aPre !== bPre) return aPre - bPre;
      return b.cpus - a.cpus;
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

  // Save profile if requested
  if (explicit["save-as"]) {
    const profileToSave = { repo, branch, machine: machine.name };
    if (devcontainerPath) profileToSave["devcontainer-path"] = devcontainerPath;
    if (args["location"]) profileToSave.location = args["location"];
    if (args["display-name"]) profileToSave["display-name"] = args["display-name"];
    saveProfile(explicit["save-as"], profileToSave);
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
  let codespaceName;
  try {
    codespaceName = execSync(ghArgs.join(" "), { encoding: "utf-8" }).trim();
  } catch (err) {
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
    ...(explicit["save-as"] ? { savedAs: explicit["save-as"] } : {}),
  });
}

main();

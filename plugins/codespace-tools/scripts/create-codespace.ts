#!/usr/bin/env npx tsx
import { execSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { homedir } from "os";

const PROFILES_PATH = join(homedir(), ".claude", "memory", "codespace-profiles.json");

interface Profile {
  repo: string;
  branch: string;
  machine: string;
  devcontainerPath?: string;
  location?: string;
  displayNamePrefix?: string;
}

type Profiles = Record<string, Profile>;

interface Machine {
  name: string;
  displayName: string;
  cpus: number;
  memoryGb: number;
  storageGb: number;
  prebuildAvailable: boolean;
}

interface DevContainer {
  path: string;
  name: string;
}

// All output goes through this — always valid JSON, always exit 0
function output(data: Record<string, unknown>): void {
  console.log(JSON.stringify(data, null, 2));
}

function loadProfiles(): Profiles {
  if (!existsSync(PROFILES_PATH)) return {};
  try {
    return JSON.parse(readFileSync(PROFILES_PATH, "utf-8"));
  } catch {
    return {};
  }
}

function saveProfiles(profiles: Profiles): void {
  const dir = dirname(PROFILES_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(PROFILES_PATH, JSON.stringify(profiles, null, 2) + "\n");
}

function exec(cmd: string): string | null {
  try {
    return execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

function queryRepo(repo: string): { machines: Machine[]; devcontainers: DevContainer[] } {
  const machines: Machine[] = [];
  const devcontainers: DevContainer[] = [];

  const machinesJson = exec(`gh api repos/${repo}/codespaces/machines`);
  if (machinesJson) {
    try {
      const data = JSON.parse(machinesJson);
      for (const m of data.machines || []) {
        machines.push({
          name: m.name,
          displayName: m.display_name,
          cpus: m.cpus,
          memoryGb: Math.round(m.memory_in_bytes / (1024 ** 3)),
          storageGb: Math.round(m.storage_in_bytes / (1024 ** 3)),
          prebuildAvailable: m.prebuild_availability === "ready",
        });
      }
    } catch { /* ignore */ }
  }

  const devcontainersJson = exec(`gh api repos/${repo}/codespaces/devcontainers`);
  if (devcontainersJson) {
    try {
      const data = JSON.parse(devcontainersJson);
      for (const d of data.devcontainers || []) {
        devcontainers.push({
          path: d.path,
          name: d.display_name || d.name || d.path,
        });
      }
    } catch { /* ignore */ }
  }

  return { machines, devcontainers };
}

// --- Commands ---

function listProfiles(): void {
  output({ ok: true, profiles: loadProfiles() });
}

function getProfile(name: string): void {
  const profiles = loadProfiles();
  const profile = profiles[name];
  if (!profile) {
    output({ ok: true, found: false, name });
  } else {
    output({ ok: true, found: true, name, profile });
  }
}

function saveProfile(name: string, profileJson: string): void {
  let profile: Profile;
  try {
    profile = JSON.parse(profileJson);
  } catch (e: any) {
    output({ ok: false, error: `Invalid JSON: ${e.message}` });
    return;
  }
  const profiles = loadProfiles();
  profiles[name] = profile;
  saveProfiles(profiles);
  output({ ok: true, saved: true, name, profile });
}

function detect(repoOverride?: string): void {
  const result: Record<string, unknown> = {
    ok: true,
    repo: null,
    branch: null,
    availableMachines: [],
    devcontainers: [],
    frequentMachine: null,
    suggestedDisplayPrefix: null,
  };

  if (repoOverride) {
    result.repo = repoOverride;
  } else {
    const remoteUrl = exec("git remote get-url origin");
    if (remoteUrl) {
      const match = remoteUrl.match(/github\.com[:/](.+?\/.+?)(?:\.git)?$/);
      if (match) result.repo = match[1];
    }
  }

  const branch = exec("git rev-parse --abbrev-ref HEAD");
  if (branch && branch !== "HEAD") {
    result.branch = branch;
  }

  if (result.repo) {
    const repo = result.repo as string;
    const { machines, devcontainers } = queryRepo(repo);
    result.availableMachines = machines;
    result.devcontainers = devcontainers;

    const machineList = exec(
      `gh codespace list --repo ${repo} --json machineName --jq '.[].machineName'`
    );
    if (machineList) {
      const counts: Record<string, number> = {};
      for (const m of machineList.split("\n").filter(Boolean)) {
        counts[m] = (counts[m] || 0) + 1;
      }
      const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 0) {
        result.frequentMachine = sorted[0][0];
      }
    }

    const repoName = repo.split("/").pop();
    if (repoName) result.suggestedDisplayPrefix = repoName;
  }

  output(result);
}

function createCodespace(profileOrJson: string): void {
  // Resolve profile
  let profile: Profile;
  try {
    profile = JSON.parse(profileOrJson);
  } catch {
    const profiles = loadProfiles();
    const found = profiles[profileOrJson];
    if (!found) {
      output({ ok: false, error: `Profile "${profileOrJson}" not found`, availableProfiles: Object.keys(loadProfiles()) });
      return;
    }
    profile = found;
  }

  // Validate required fields
  if (!profile.repo) {
    output({ ok: false, error: "Profile is missing 'repo' field" });
    return;
  }
  if (!profile.machine) {
    output({ ok: false, error: "Profile is missing 'machine' field. Run 'detect <repo>' to see available machines." });
    return;
  }

  // Validate machine and devcontainer against GitHub API
  const { machines: availableMachines, devcontainers } = queryRepo(profile.repo);
  if (availableMachines.length > 0) {
    const validNames = availableMachines.map(m => m.name);
    if (!validNames.includes(profile.machine)) {
      output({
        ok: false,
        error: `Machine "${profile.machine}" is not available for ${profile.repo}`,
        availableMachines,
      });
      return;
    }
  }

  if (profile.devcontainerPath && devcontainers.length > 0) {
    const validPaths = devcontainers.map(d => d.path);
    if (!validPaths.includes(profile.devcontainerPath)) {
      output({
        ok: false,
        error: `Devcontainer "${profile.devcontainerPath}" is not available for ${profile.repo}`,
        availableDevcontainers: devcontainers,
      });
      return;
    }
  }

  // Build gh codespace create command
  const args = [
    "gh", "codespace", "create",
    "--repo", profile.repo,
    "--branch", profile.branch || "main",
    "--machine", profile.machine,
  ];

  if (profile.devcontainerPath) {
    args.push("--devcontainer-path", profile.devcontainerPath);
  }
  if (profile.location) {
    args.push("--location", profile.location);
  }
  if (profile.displayNamePrefix) {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    args.push("--display-name", `${profile.displayNamePrefix}-${date}`);
  }

  let codespaceName: string;
  try {
    codespaceName = execSync(args.join(" "), { encoding: "utf-8" }).trim();
  } catch (err: any) {
    output({ ok: false, error: `gh codespace create failed`, details: err.stderr?.trim() || err.message, command: args.join(" ") });
    return;
  }

  // Poll for availability
  const timeout = 5 * 60 * 1000;
  const start = Date.now();
  let state = "Unknown";

  while (Date.now() - start < timeout) {
    try {
      state = execSync(
        `gh codespace view --codespace ${codespaceName} --json state --jq '.state'`,
        { encoding: "utf-8" }
      ).trim();
    } catch {
      // ignore transient errors
    }

    if (state === "Available") break;
    execSync(`sleep 5`);
  }

  output({
    ok: true,
    codespaceName,
    state,
    repo: profile.repo,
    branch: profile.branch || "main",
    timedOut: state !== "Available",
  });
}

// --- CLI dispatch ---

const [command, ...rest] = process.argv.slice(2);

switch (command) {
  case "list":
    listProfiles();
    break;

  case "get":
    if (!rest[0]) { output({ ok: false, error: "Usage: get <profile-name>" }); break; }
    getProfile(rest[0]);
    break;

  case "save":
    if (!rest[0] || !rest[1]) { output({ ok: false, error: "Usage: save <profile-name> '<json>'" }); break; }
    saveProfile(rest[0], rest[1]);
    break;

  case "detect":
    detect(rest[0]);
    break;

  case "create":
    if (!rest[0]) { output({ ok: false, error: "Usage: create <profile-name|json>" }); break; }
    createCodespace(rest[0]);
    break;

  default:
    output({ ok: false, error: "Unknown command", usage: "list | get <name> | save <name> '<json>' | detect [repo] | create <name|json>" });
    break;
}

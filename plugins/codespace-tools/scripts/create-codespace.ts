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

// --- Commands ---

function listProfiles(): void {
  const profiles = loadProfiles();
  console.log(JSON.stringify({ profiles }, null, 2));
}

function getProfile(name: string): void {
  const profiles = loadProfiles();
  const profile = profiles[name];
  if (!profile) {
    console.log(JSON.stringify({ found: false, name }));
  } else {
    console.log(JSON.stringify({ found: true, name, profile }, null, 2));
  }
}

function saveProfile(name: string, profile: Profile): void {
  const profiles = loadProfiles();
  profiles[name] = profile;
  saveProfiles(profiles);
  console.log(JSON.stringify({ saved: true, name, profile }, null, 2));
}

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

interface DetectResult {
  repo: string | null;
  branch: string | null;
  availableMachines: Machine[];
  devcontainers: DevContainer[];
  frequentMachine: string | null;
  suggestedDisplayPrefix: string | null;
}

function queryRepo(repo: string): { machines: Machine[]; devcontainers: DevContainer[] } {
  const machines: Machine[] = [];
  const devcontainers: DevContainer[] = [];

  // Query available machine types from GitHub API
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
    } catch { /* ignore parse errors */ }
  }

  // Query devcontainer configurations from GitHub API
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
    } catch { /* ignore parse errors */ }
  }

  return { machines, devcontainers };
}

function detect(repoOverride?: string): void {
  const result: DetectResult = {
    repo: null,
    branch: null,
    availableMachines: [],
    devcontainers: [],
    frequentMachine: null,
    suggestedDisplayPrefix: null,
  };

  // Detect repo from git remote (or use override)
  if (repoOverride) {
    result.repo = repoOverride;
  } else {
    const remoteUrl = exec("git remote get-url origin");
    if (remoteUrl) {
      const match = remoteUrl.match(/github\.com[:/](.+?\/.+?)(?:\.git)?$/);
      if (match) {
        result.repo = match[1];
      }
    }
  }

  // Detect current branch
  const branch = exec("git rev-parse --abbrev-ref HEAD");
  if (branch && branch !== "HEAD") {
    result.branch = branch;
  }

  if (result.repo) {
    // Query available machines and devcontainers from GitHub API
    const { machines, devcontainers } = queryRepo(result.repo);
    result.availableMachines = machines;
    result.devcontainers = devcontainers;

    // Detect most-used machine type from existing codespaces
    const machineList = exec(
      `gh codespace list --repo ${result.repo} --json machineName --jq '.[].machineName'`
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

    // Suggest display name prefix from repo name
    const repoName = result.repo.split("/").pop();
    if (repoName) {
      result.suggestedDisplayPrefix = repoName;
    }
  }

  console.log(JSON.stringify(result, null, 2));
}

function createCodespace(profileOrJson: string): void {
  let profile: Profile;

  // Try parsing as JSON first (inline profile), otherwise look up by name
  try {
    profile = JSON.parse(profileOrJson);
  } catch {
    const profiles = loadProfiles();
    const found = profiles[profileOrJson];
    if (!found) {
      console.error(`Profile "${profileOrJson}" not found`);
      process.exit(1);
    }
    profile = found;
  }

  // Validate required fields
  if (!profile.repo) {
    console.error("Error: profile is missing 'repo' field");
    process.exit(1);
  }
  if (!profile.machine) {
    console.error("Error: profile is missing 'machine' field. Run 'detect <repo>' to see available machines.");
    process.exit(1);
  }

  // Validate machine and devcontainer against GitHub API
  const { machines: availableMachines, devcontainers } = queryRepo(profile.repo);
  if (availableMachines.length > 0) {
    const validNames = availableMachines.map(m => m.name);
    if (!validNames.includes(profile.machine)) {
      console.error(`Error: machine "${profile.machine}" is not available for ${profile.repo}`);
      console.error(`Available machines:`);
      for (const m of availableMachines) {
        console.error(`  - ${m.name} (${m.displayName}${m.prebuildAvailable ? ", prebuild ready" : ""})`);
      }
      process.exit(1);
    }
  }

  if (profile.devcontainerPath && devcontainers.length > 0) {
    const validPaths = devcontainers.map(d => d.path);
    if (!validPaths.includes(profile.devcontainerPath)) {
      console.error(`Error: devcontainer "${profile.devcontainerPath}" is not available for ${profile.repo}`);
      console.error(`Available devcontainers:`);
      for (const d of devcontainers) {
        console.error(`  - ${d.path} (${d.name})`);
      }
      process.exit(1);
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

  console.log(`Running: ${args.join(" ")}`);

  let codespaceName: string;
  try {
    codespaceName = execSync(args.join(" "), { encoding: "utf-8" }).trim();
  } catch (err: any) {
    console.error(`Failed to create codespace: ${err.message}`);
    process.exit(1);
  }

  console.log(`Codespace created: ${codespaceName}`);
  console.log("Waiting for codespace to become Available...");

  // Poll for availability
  const timeout = 5 * 60 * 1000; // 5 minutes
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
    console.log(`  State: ${state} (${Math.round((Date.now() - start) / 1000)}s elapsed)`);
    execSync(`sleep 5`);
  }

  const result = {
    codespaceName,
    state,
    repo: profile.repo,
    branch: profile.branch,
    timedOut: state !== "Available",
  };

  console.log("\n" + JSON.stringify(result, null, 2));
}

// CLI dispatch
const [command, ...rest] = process.argv.slice(2);

switch (command) {
  case "list":
    listProfiles();
    break;

  case "get":
    if (!rest[0]) { console.error("Usage: get <profile-name>"); process.exit(1); }
    getProfile(rest[0]);
    break;

  case "save": {
    if (!rest[0] || !rest[1]) {
      console.error('Usage: save <profile-name> \'<json>\'');
      process.exit(1);
    }
    const profile: Profile = JSON.parse(rest[1]);
    saveProfile(rest[0], profile);
    break;
  }

  case "detect":
    detect(rest[0]); // optional repo override, e.g. "owner/repo"
    break;

  case "create":
    if (!rest[0]) { console.error("Usage: create <profile-name|json>"); process.exit(1); }
    createCodespace(rest[0]);
    break;

  default:
    console.error("Commands: list, get <name>, save <name> '<json>', detect [repo], create <name|json>");
    process.exit(1);
}

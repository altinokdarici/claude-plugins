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
  return JSON.parse(readFileSync(PROFILES_PATH, "utf-8"));
}

function saveProfiles(profiles: Profiles): void {
  const dir = dirname(PROFILES_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(PROFILES_PATH, JSON.stringify(profiles, null, 2) + "\n");
}

function listProfiles(): void {
  const profiles = loadProfiles();
  const names = Object.keys(profiles);
  if (names.length === 0) {
    console.log(JSON.stringify({ profiles: {} }));
    return;
  }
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

  // Build gh codespace create command
  const args = [
    "gh", "codespace", "create",
    "--repo", profile.repo,
    "--branch", profile.branch,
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
  const interval = 5000; // 5 seconds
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

  case "create":
    if (!rest[0]) { console.error("Usage: create <profile-name|json>"); process.exit(1); }
    createCodespace(rest[0]);
    break;

  default:
    console.error("Commands: list, get <name>, save <name> '<json>', create <name|json>");
    process.exit(1);
}

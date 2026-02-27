---
name: create-codespace
description: Create a GitHub Codespace using saved configuration profiles
---

# Create Codespace

Create a GitHub Codespace using saved configuration profiles. Profiles are remembered across sessions so you can quickly spin up codespaces for repos you use frequently.

## IMPORTANT

**NEVER run `gh codespace create` directly.** The `gh` CLI prompts interactively for machine selection in non-interactive terminals, which will fail. Always use the helper script below — it passes all required flags explicitly.

The helper script is at: `~/Repo/altinok/claude-plugins/plugins/codespace-tools/scripts/create-codespace.ts`
Run it with: `npx tsx <script> <command> [args]`

## Script commands

```
npx tsx <script> list                       # List all saved profiles (JSON)
npx tsx <script> get <name>                 # Get a specific profile (JSON with found: true/false)
npx tsx <script> save <name> '<json>'       # Save a profile
npx tsx <script> detect [owner/repo]        # Auto-detect settings + query repo for machines & devcontainers
npx tsx <script> create <name>              # Create codespace from saved profile + poll until Available
npx tsx <script> create '<json>'            # Create codespace from inline JSON + poll until Available
```

## Instructions

### Step 1: Check for existing profiles

Run `npx tsx <script> get <profile-name>` if the user provided a profile name argument, otherwise run `npx tsx <script> list`.

**If a saved profile was found** (`found: true`):
- Show the user the saved config in a compact summary
- Ask the user to confirm, then skip to Step 4

**If a profile name was given but not found** (`found: false`):
- Tell the user briefly, then continue to Step 2 (the name will be used when saving)

**If no profile name was given and profiles exist:**
- Show available profiles and ask which one to use, or if they want a new one
- If they pick an existing one, skip to Step 4

### Step 2: Auto-detect settings

Run `npx tsx <script> detect` (or `detect owner/repo` if the user specified a repo). The script returns JSON with:
- `repo` — from git remote origin or the override (owner/repo)
- `branch` — current git branch
- `availableMachines` — array of machines available for this repo from the GitHub API, each with:
  - `name` — machine identifier to pass to `gh codespace create`
  - `displayName` — human-readable label (e.g. "16 cores, 64 GB RAM, 256 GB storage")
  - `cpus`, `memoryGb`, `storageGb` — specs
  - `prebuildAvailable` — whether a prebuild is ready (faster startup)
- `devcontainers` — array of devcontainer configs available for this repo from the GitHub API, each with:
  - `path` — devcontainer.json path to pass to `gh codespace create`
  - `name` — human-readable name
- `frequentMachine` — most-used machine type from user's existing codespaces for this repo
- `suggestedDisplayPrefix` — repo name as a display name prefix suggestion

### Step 3: Collect missing settings — ask only what's needed

Build the profile from detected values + user input. The goal is to **minimize questions**.

**For each field, use this priority:**
1. Use the detected/queried value if available
2. Use a sensible default if no detection was possible
3. Only ask the user if there's ambiguity (multiple choices) or no data at all

**Specifically:**
- **repo**: Use `detected.repo`. If null (not in a git repo), ask the user. If the user provides a repo, re-run detect with that repo to fetch its machines and devcontainers.
- **branch**: Use `detected.branch`. If null, default to `main`.
- **machine**: MUST come from the `availableMachines` list returned by `detect`. Never guess or hardcode machine names — they vary per repo. If `detected.frequentMachine` exists and is in `availableMachines`, use it. If `availableMachines` has exactly 1 entry, use it silently. If multiple entries, present them to the user (show displayName + prebuild status) and let them pick. Prefer prebuilt machines by listing them first. If `availableMachines` is empty (API error), ask the user to provide the exact machine name.
- **devcontainerPath**: If `detected.devcontainers` has exactly 1 entry, use it silently. If multiple entries, ask the user to pick (show the name for each). If empty, omit.
- **location**: Don't ask. Omit and let GitHub pick the closest region.
- **displayNamePrefix**: Use `detected.suggestedDisplayPrefix`. Don't ask.

**Present the assembled profile to the user for confirmation.** Show which values were auto-detected. Use a single confirmation question — the user can say yes or ask to change specific values.

If a profile name was provided (or collected), save it:
```bash
npx tsx <script> save "<profile-name>" '<assembled-profile-json>'
```

If no profile name was provided yet, suggest one based on the repo name and ask the user to confirm or rename.

### Step 4: Create the codespace

Run:
```bash
npx tsx <script> create "<profile-name>"
```

This will:
1. Look up the profile
2. Run `gh codespace create` with the correct flags
3. Poll until state is `Available` (5 min timeout)
4. Output JSON result with `codespaceName`, `state`, `repo`, `branch`, `timedOut`

### Step 5: Report results

Tell the user:
- The codespace name and state
- The repo and branch
- If it timed out
- Remind them they can reuse this profile: `/codespace-tools:create-codespace <name>`

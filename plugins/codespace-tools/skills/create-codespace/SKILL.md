---
name: create-codespace
description: Create a GitHub Codespace using saved configuration profiles
---

# Create Codespace

Create a GitHub Codespace using saved configuration profiles. Profiles are remembered across sessions so you can quickly spin up codespaces for repos you use frequently.

The helper script is at: `$PLUGIN_DIR/scripts/create-codespace.ts`
Run it with: `npx tsx "$PLUGIN_DIR/scripts/create-codespace.ts" <command> [args]`

Where `$PLUGIN_DIR` is the directory containing this plugin's `.claude-plugin/plugin.json`. Resolve it relative to this skill file — it is two directories up from this SKILL.md:
`$(dirname "$(dirname "$(dirname "$0")")")/scripts/create-codespace.ts`

In practice, use the absolute path: `~/Repo/altinok/claude-plugins/plugins/codespace-tools/scripts/create-codespace.ts`

## Script commands

```
npx tsx <script> list                       # List all saved profiles (JSON)
npx tsx <script> get <name>                 # Get a specific profile (JSON with found: true/false)
npx tsx <script> save <name> '<json>'       # Save a profile
npx tsx <script> create <name>              # Create codespace from saved profile + poll until Available
npx tsx <script> create '<json>'            # Create codespace from inline JSON + poll until Available
```

## Instructions

### Step 1: Check for existing profiles

Run: `npx tsx <script> get <profile-name>` if the user provided a profile name argument, otherwise run `npx tsx <script> list`.

### Step 2: Profile resolution

**If a profile name was provided AND the script returned `found: true`:**
- Display the saved configuration to the user
- Ask the user to confirm they want to create a codespace with these settings
- If confirmed, proceed to Step 4

**If a profile name was provided BUT the script returned `found: false`:**
- Tell the user no profile named "{name}" was found
- Proceed to Step 3 to collect configuration, using the provided name as the profile name to save

**If no profile name was provided:**
- Show available profiles from the `list` output and ask the user which one to use, or if they want to create a new profile
- If they pick an existing profile, proceed to Step 4
- If they want a new profile, ask for a profile name and proceed to Step 3

### Step 3: Collect and save a new profile

Ask the user for the following settings using the AskUserQuestion tool. Ask all questions at once:

1. **GitHub repo** (required) — in `owner/repo` format
2. **Branch** — default: `main`
3. **Machine type** — default: `basicLinux32gb`. Common options:
   - `basicLinux32gb` (2-core, 32GB storage)
   - `standardLinux32gb` (4-core, 32GB storage)
   - `premiumLinux` (8-core, 64GB storage)
   - `largePremiumLinux` (16-core, 128GB storage)
4. **Devcontainer path** (optional) — path to a devcontainer.json if the repo has multiple
5. **Location** (optional) — one of: `EastUs`, `WestUs2`, `WestEurope`, `SouthEastAsia`
6. **Display name prefix** (optional) — prefix for the codespace display name

After collecting, save the profile by running:
```bash
npx tsx <script> save "<profile-name>" '{"repo":"owner/repo","branch":"main","machine":"basicLinux32gb","devcontainerPath":"","location":"","displayNamePrefix":""}'
```

Fill in the actual values the user provided. Omit empty optional fields or set them to empty strings.

### Step 4: Create the codespace

Run:
```bash
npx tsx <script> create "<profile-name>"
```

This will:
1. Look up the profile settings
2. Run `gh codespace create` with the correct flags
3. Poll `gh codespace view` every 5 seconds until state is `Available` (5 min timeout)
4. Output a JSON result with `codespaceName`, `state`, `repo`, `branch`, and `timedOut`

### Step 5: Report results

Based on the script output, tell the user:
- The codespace name
- The current state (should be "Available")
- The repo and branch it was created from
- Whether it timed out waiting for availability
- Remind them they can use `/codespace-tools:create-codespace <profile-name>` next time for quick creation

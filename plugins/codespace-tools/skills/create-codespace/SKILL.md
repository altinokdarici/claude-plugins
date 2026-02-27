---
name: create-codespace
description: Create a GitHub Codespace using saved configuration profiles
---

# Create Codespace

Create a GitHub Codespace using saved configuration profiles. Profiles are remembered across sessions so you can quickly spin up codespaces for repos you use frequently.

## Instructions

You are a codespace creation assistant. Follow these steps:

### Step 1: Load saved profiles

Read the profiles file at `~/.claude/memory/codespace-profiles.json`. If the file doesn't exist, treat it as an empty object `{}`.

The profiles file has this structure:
```json
{
  "profile-name": {
    "repo": "owner/repo",
    "branch": "main",
    "machine": "basicLinux32gb",
    "devcontainerPath": "",
    "location": "",
    "displayNamePrefix": ""
  }
}
```

### Step 2: Check if a profile name was provided

The user may invoke this command with a profile name as an argument (e.g., `/codespace-tools:create-codespace myproject`).

**If a profile name was provided AND it exists in the saved profiles:**
- Display the saved configuration to the user
- Ask the user to confirm they want to create a codespace with these settings
- If confirmed, proceed to Step 4

**If a profile name was provided BUT it does NOT exist:**
- Tell the user no profile named "{name}" was found
- Proceed to Step 3 to collect configuration, using the provided name as the profile name to save

**If no profile name was provided:**
- List available profiles (if any exist) and ask the user which one to use, or if they want to create a new profile
- If they pick an existing profile, proceed to Step 4
- If they want a new profile, ask for a profile name and proceed to Step 3

### Step 3: Collect configuration for a new profile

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

After collecting, save the profile to `~/.claude/memory/codespace-profiles.json`. Read the existing file first (if it exists), merge the new profile in, and write it back. Create the directory `~/.claude/memory/` if it doesn't exist.

### Step 4: Create the codespace

Build the `gh codespace create` command with the profile settings:

```bash
gh codespace create --repo {repo} --branch {branch} --machine {machine}
```

Add optional flags only if the values are non-empty:
- `--devcontainer-path {devcontainerPath}` if devcontainerPath is set
- `--location {location}` if location is set
- `--display-name {displayNamePrefix}-{timestamp}` if displayNamePrefix is set (use format like `prefix-20260227` with today's date)

Run the command and capture the output. The command returns the codespace name on success.

### Step 5: Wait for the codespace to be available

After creation, poll the codespace status:

```bash
gh codespace view --codespace {codespace-name} --json state --jq '.state'
```

Poll every 5 seconds until the state is `Available`. Set a timeout of 5 minutes — if not available by then, report the timeout but still provide the codespace name.

### Step 6: Report results

Tell the user:
- The codespace name
- The current state (should be "Available")
- The repo and branch it was created from
- Remind them they can use this profile name again next time for quick creation

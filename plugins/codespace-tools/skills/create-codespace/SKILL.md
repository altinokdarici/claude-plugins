---
name: create-codespace
description: Create a GitHub Codespace for a repo
---

# Create Codespace

**Do not run `gh codespace create` directly** — it fails without `--machine` in non-interactive terminals.

Use the script at `scripts/create-codespace.ts` relative to this skill's plugin directory:

```bash
npx tsx "$(dirname "$(dirname "$(cd "$(dirname "$0")" && pwd)")")/scripts/create-codespace.ts" --repo <owner/repo> [options]
```

## Options

Only `--repo` is required. Everything else has smart defaults:

| Flag | Default | Description |
|---|---|---|
| `--repo` | (required) | GitHub repo in `owner/repo` format |
| `--branch` | `main` | Branch to create from |
| `--machine` | auto-picked | Prefers prebuild-ready, then smallest. Validated against the repo's available machines. |
| `--devcontainer-path` | auto-detected | Used if the repo has exactly one devcontainer config |
| `--location` | GitHub default | `EastUs`, `WestUs2`, `WestEurope`, `SouthEastAsia` |
| `--display-name` | none | Display name for the codespace |

## Output

JSON with `ok: true/false`. On success: `codespaceName`, `state`, `machine`, `machineDisplay`, `branch`, `devcontainerPath`, `timedOut`.

On error: `error` message plus context (e.g. `availableMachines` if machine name was invalid).

## Instructions

1. If the user doesn't specify a repo, ask them for one.
2. Run the script. Pass any overrides the user mentioned.
3. Report the result: codespace name, machine, state.

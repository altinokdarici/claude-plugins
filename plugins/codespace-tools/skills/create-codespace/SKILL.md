---
name: create-codespace
description: Create a GitHub Codespace for a repo
---

# Create Codespace

Run the script to create a codespace. **Do not run `gh codespace create` directly** — it fails without `--machine`.

```bash
npx tsx ~/Repo/altinok/claude-plugins/plugins/codespace-tools/scripts/create-codespace.ts <owner/repo> [branch]
```

The script handles everything: queries available machines, picks the best one (prebuilt, smallest), finds the devcontainer config, creates the codespace, and polls until it's ready.

It outputs JSON with `ok: true/false`. On success, report the `codespaceName`, `machineDisplay`, and `state` to the user.

If the user doesn't specify a repo, ask them for one in `owner/repo` format.

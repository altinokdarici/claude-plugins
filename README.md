# claude-plugins

Personal Claude Code plugin marketplace by altinok.

## Plugins

### codespace-tools

Create and manage GitHub Codespaces with remembered configuration profiles.

**Commands:**
- `/codespace-tools:create-codespace [profile-name]` — Create a codespace using a saved profile or configure a new one

**Usage:**
```bash
# Use with Claude Code
claude --plugin-dir ~/Repo/altinok/claude-plugins/plugins/codespace-tools

# First run — will prompt for configuration
/codespace-tools:create-codespace odsp

# Subsequent runs — recalls saved profile
/codespace-tools:create-codespace odsp
```

Profiles are saved to `~/.claude/memory/codespace-profiles.json`.

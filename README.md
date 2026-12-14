# claude-code-mods

Personal Claude Code mods.

## define-on-select

Highlight a word or short phrase from the chat and a short, plain explanation of it appears above the prompt, using the surrounding message for context. The box hides after 5s. Hovering over it pauses that, and clicking it closes it. `/define on|off` toggles it.

### Install

At the prompt of a Claude Code terminal session:

```
/plugin install define-on-select --marketplace firas145/claude-code-mods
```

Answer `y` to add the marketplace, then pick a scope (user = every session).

From a shell:

```
claude plugin install define-on-select --marketplace firas145/claude-code-mods
```

In the desktop app: click + next to the prompt box, then Plugins, then Add marketplace with `firas145/claude-code-mods`, then Add plugin.

This repository is private, so installing needs read access on GitHub plus a git credential for github.com on your machine (an SSH key, or `gh auth login` then `gh auth setup-git`).

# DealPortrait CLI

Official CLI for [DealPortrait](https://dealportrait.com) (`dealportrait`). Research prospects, inspect your Seller Playbook, build co-branded interactive B2B sales proposals and Digital Sales Rooms, lint copy and WCAG contrast, capture screenshots, publish buyer URLs, and monitor engagement directly from your terminal or local AI agent.

## Installation

```bash
npm install -g dealportrait
```

Or run without a global install:

```bash
npx dealportrait login
```

Requires **Node.js 20+** and works on macOS, Linux, and Windows.

## Authentication

### 1. Browser OAuth 2.1 login (Recommended)

```bash
dealportrait login
```

Opens your browser via OAuth 2.1 (PKCE `S256` with dynamic client registration), lets you choose account-wide or workspace-pinned access, and stores credentials securely (`0600` file permissions) with silent refresh-token rotation.

For SSH or headless shells:

```bash
dealportrait login --no-browser
```

### 2. API Key (CI / OpenClaw / Secret Manager)

Set an environment variable so keys never enter shell history or LLM chat prompts:

```bash
export DEALPORTRAIT_API_KEY="dpmcp_user_..."
dealportrait whoami
```

Or pipe a key into the local credential store without putting it in command-line arguments:

```bash
printf "%s" "$DEALPORTRAIT_API_KEY" | dealportrait login --api-key-stdin
```

Generate keys in DealPortrait Studio under **Settings -> MCP Access**.

## Quickstart Workflow

```bash
# 1. Verify connectivity, auth, and workspace scopes
dealportrait doctor

# 2. Read your Seller Offer Playbook
dealportrait playbook get

# 3. Create a prospect company and extract its Brand Kit
dealportrait prospects create --name "Acme Corp" --website https://acme.com --wait

# 4. Generate a starter proposal JSON payload and create a draft deck
dealportrait decks create --example swiss_editorial_proposal > proposal.json
dealportrait decks create --file proposal.json

# 5. Lint copy, contrast, and leaks, then capture screenshots
dealportrait decks lint 456
dealportrait decks screenshot 456 --out ./captures

# 6. Publish when ready
dealportrait decks publish 456
```

## Agent & Automation Features

- **`--json` everywhere:** Clean JSON on `stdout`; diagnostics, login URLs, and errors strictly on `stderr`.
- **Stdin piping (`--file -`):** Pipe generated payloads straight from an agent or `jq` without temp files:
  `cat proposal.json | dealportrait decks create --file - --json`
- **Deterministic exit codes:**
  - `0`: Success
  - `1`: General runtime or network error
  - `2`: Usage or validation error (`400`, lint failures)
  - `3`: Authentication required or expired (`401`)
  - `4`: Insufficient scope or workspace pin mismatch (`403`)
  - `5`: Resource not found (`404`)
- **Zero-secret exposure:** Stored and env credentials stay in the local process and are never printed in terminal or JSON outputs.

## Commands Overview

| Command | Description |
| --- | --- |
| `dealportrait login` | Browser OAuth 2.1 login (`--no-browser`, `--api-key-stdin`) |
| `dealportrait logout` | Remove locally stored credentials |
| `dealportrait whoami` | Inspect user session, workspaces, role, and scopes |
| `dealportrait doctor` | Check Node version, API gateway health, auth, and permissions |
| `dealportrait playbook get \| set` | Read or update localized Seller Offer Playbooks (supports `--offer <slug>`) |
| `dealportrait documents list \| upload` | List or upload PDFs, DOCX, Markdown, CSV, and images to Offer/Company Vault |
| `dealportrait prospects list \| get \| create \| update \| note \| add-stakeholders` | Manage prospects, Brand Kit overrides (`--logo-file`, `--accent-hex`), notes, and stakeholders |
| `dealportrait decks list \| get` | List proposals or inspect pages, outline, sections, and Editor URL |
| `dealportrait decks create \| clone \| edit \| delete` | Create from structured JSON, 70/30 clone, edit surgically, or delete drafts (`--yes`) |
| `dealportrait decks lint \| screenshot` | Validate markup/contrast/leaks and capture desktop/mobile PNGs |
| `dealportrait decks publish \| open \| signals` | Publish live buyer URLs, open in browser, or read buyer telemetry |
| `dealportrait blueprints list \| schema \| enable \| dry-run \| render` | Discover Blueprints, enable Blueprint mode, inspect slots, dry-run validate rows in memory, and batch-render 1-25 ABM rooms |
| `dealportrait batches list \| get \| open \| publish \| export` | Inspect Contact-Sheet batches, publish approved subsets, and export RFC-4180 CSV |

## Security & Trust

- Minimal footprint: only one runtime dependency (`commander`) using Node's native `fetch`, `crypto`, and `http`.
- Source code is MIT-licensed and open at [github.com/dealportrait/cli](https://github.com/dealportrait/cli).
- Full documentation at [dealportrait.com/docs/cli/](https://dealportrait.com/docs/cli/).

## Related Repositories

- **Agent Skills (`skills.sh` / ClawHub / Claude Marketplace):** [dealportrait/skills](https://github.com/dealportrait/skills) (`npx skills add dealportrait/skills -g`)
- **Hosted OAuth 2.1 MCP Server & Plugin:** [dealportrait/dealportrait-mcp](https://github.com/dealportrait/dealportrait-mcp) (`https://mcp.dealportrait.com/mcp`)

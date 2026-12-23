# DealPortrait CLI (`dealportrait`)

[![npm version](https://img.shields.io/npm/v/dealportrait)](https://www.npmjs.com/package/dealportrait)
[![License: MIT](https://img.shields.io/npm/l/dealportrait)](https://github.com/dealportrait/cli/blob/main/LICENSE)
[![Node.js >= 20](https://img.shields.io/node/v/dealportrait)](https://nodejs.org)

**Infrastructure for agent-driven B2B proposal creation, delivery, and tracking.**

`dealportrait` is the official command-line interface for [DealPortrait](https://dealportrait.com), an interactive B2B sales proposal and Digital Sales Room (DSR) platform built for AI agents and GTM automation. Research prospects, extract Brand Kits, turn Seller Offer Playbooks and discovery notes into co-branded web proposals, lint copy and WCAG contrast, batch-render personalized ABM Buyer Rooms from Blueprints, present live in F5 fullscreen slide mode, and inspect post-send engagement signals directly from your terminal or coding agent.

- **Docs:** [CLI Guide](https://dealportrait.com/docs/cli/) | [MCP Server](https://dealportrait.com/docs/mcp-server/) | [REST API (OpenAPI 3.1)](https://dealportrait.com/docs/rest-api/)
- **Free Account (2 live rooms, no card required):** [app.dealportrait.com/register](https://app.dealportrait.com/register)
- **Open Agent Skills:** `npx skills add dealportrait/skills -g` ([github.com/dealportrait/skills](https://github.com/dealportrait/skills))
- **Hosted OAuth 2.1 MCP Server:** `https://mcp.dealportrait.com/mcp` ([github.com/dealportrait/dealportrait-mcp](https://github.com/dealportrait/dealportrait-mcp))

## Installation

```bash
npm install -g dealportrait
```

Or run without a global install:

```bash
npx dealportrait login
```

**Requirements:** Node.js **20+** on macOS, Linux, or Windows. Only one runtime dependency (`commander`), using Node's native `fetch`, `crypto`, and `http`.

### Optional: Install Open Agent Skills

Pair the CLI with DealPortrait's MIT-licensed vertical sales playbooks (`b2b-sales-proposal`, `agency-retainer-pitch`, `audit-to-offer`, `saas-roi-business-case`) so Claude Code, Cursor, Codex, or OpenClaw follow structured commercial layout, F5 slide, and QA rules automatically:

```bash
npx skills add dealportrait/skills -g
```

Claude Code Marketplace: `/plugin marketplace add dealportrait/skills`

## Authentication

### 1. Browser OAuth 2.1 Login (Recommended)

```bash
dealportrait login
```

Opens your browser via OAuth 2.1 (PKCE `S256` with dynamic client registration), lets you choose account-wide or workspace-pinned access, and stores credentials locally (`0600` file permissions) with silent refresh-token rotation.

For SSH or headless shells:

```bash
dealportrait login --no-browser
```

### 2. API Key (CI / OpenClaw / Clay / Secret Manager)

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

This example walks through the full proposal lifecycle: prospect enrichment, grounded proposal generation, automated quality validation, publishing, and post-send buyer signal inspection.

```bash
# 1. Verify connectivity, auth, and workspace scopes
dealportrait doctor

# 2. Read your grounded Seller Offer Playbook
dealportrait playbook get

# 3. Create a prospect company and extract its live Brand Kit
dealportrait prospects create --name "Acme Corp" --website https://acme.com --wait

# 4. Generate a starter proposal JSON payload and create a draft deck
dealportrait decks create --example swiss_editorial_proposal > proposal.json
dealportrait decks create --file proposal.json

# 5. Lint copy, WCAG contrast, and source-client leaks, then capture screenshots
dealportrait decks lint 456
dealportrait decks screenshot 456 --out ./captures

# 6. Publish live buyer URL and inspect buyer engagement signals
dealportrait decks publish 456
dealportrait decks signals 456 --json
```

## Batch ABM Blueprint Workflow

Lock one verified Master Offer as a Reusable Batch Blueprint with typed `{{slot}}` placeholders, validate account rows in memory, and render consistent 1:1 co-branded Buyer Rooms without per-room AI layout drift:

```bash
# 1. Enable a verified Master Offer deck as a Reusable Batch Blueprint
dealportrait blueprints enable 456

# 2. Inspect required {{slot}} schema keys
dealportrait blueprints schema 456 --json

# 3. Dry-run validate prospect rows in memory
dealportrait blueprints dry-run 456 --file accounts.csv

# 4. Render co-branded Buyer Rooms into a Contact-Sheet batch (1 to 25 accounts per CLI batch)
dealportrait blueprints render 456 --file accounts.csv

# 5. Review in Contact Sheet, publish approved rooms, and export RFC-4180 CSV with ?u= links
dealportrait batches open <batch_id>
dealportrait batches publish <batch_id>
dealportrait batches export <batch_id> > tracked-links.csv
```

**Automation options by scale:**
- **CLI batch rendering:** 1 to 25 accounts per batch via `dealportrait blueprints render`.
- **REST v1 API:** Programmatic single or batch rendering via `POST https://mcp.dealportrait.com/v1/blueprints/{id}/render` ([OpenAPI 3.1 Spec](https://mcp.dealportrait.com/v1/openapi.json)).
- **Clay and n8n pipelines:** Orchestrate multi-batch outbound cohorts directly from enrichment tables, subject to workspace API limits ([Clay Batch ABM Playbook](https://dealportrait.com/docs/clay-batch-api/)).

## How DealPortrait Works (Architecture & Core Concepts)

DealPortrait combines three components:

1. **Local CLI (`dealportrait`):** Command-line interface for developers, shell automation, and coding agents.
2. **Hosted API & MCP Server (`mcp.dealportrait.com`):** Authenticated OAuth 2.1 and API-key interfaces for AI assistants, Clay, n8n, and custom workflows.
3. **DealPortrait Studio (`app.dealportrait.com`):** Hosted visual environment for reviewing, editing, publishing, and monitoring Buyer Rooms.

The CLI and MCP operate directly on your DealPortrait account. Published Buyer Rooms are live hosted web experiences with dual-mode F5 slides and engagement tracking, not static local HTML or PDF exports.

**Core concepts:**
- **Seller Offer Playbook:** Your grounded commercial source of truth (offers, pricing logic, SLAs, and proof points) stored separately from prospect research.
- **Brand Kit:** Prospect visual identity (logo, colors, contrast-checked accents) extracted from a target website or overridden via CLI.
- **Blueprint:** A locked master proposal with typed `{{slot}}` placeholders used for deterministic, repeatable 1:1 ABM rendering.

## Agent & Automation Features

- **`--json` everywhere:** Clean machine-readable JSON on `stdout`; diagnostics, login URLs, and errors strictly on `stderr`.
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
| `dealportrait decks list \| get` | List proposals or inspect pages, outline, sections, and Visual Studio Editor URL |
| `dealportrait decks create \| clone \| edit \| delete` | Create from structured JSON, 70/30 clone, edit surgically, or delete drafts (`--yes`) |
| `dealportrait decks lint \| screenshot` | Validate markup, WCAG contrast, and source-client leaks, and capture desktop/mobile PNGs |
| `dealportrait decks publish \| open \| signals` | Publish live buyer URLs, open in browser, or read buyer engagement signals |
| `dealportrait blueprints list \| schema \| enable \| dry-run \| render` | Discover Blueprints, enable Blueprint mode, inspect slots, dry-run validate rows in memory, and batch-render 1 to 25 ABM rooms |
| `dealportrait batches list \| get \| open \| publish \| export` | Inspect Contact-Sheet batches, publish approved subsets, and export RFC-4180 CSV |

## Security, Privacy & Open Source

- **Open-source CLI:** MIT-licensed source code at [github.com/dealportrait/cli](https://github.com/dealportrait/cli).
- **Scoped access:** OAuth 2.1 PKCE (`S256`) with workspace pinning, `0600` local credential storage, and Viewer / Editor / Publisher roles.
- **Buyer-content privacy:** Published Buyer Rooms are private sales experiences by default and discourage search indexing and unauthorized AI crawler access (`Googlebot`, `GPTBot`, `ChatGPT-User`, `ClaudeBot`, `PerplexityBot`) via `X-Robots-Tag`, `noindex`, dynamic `robots.txt`, and `403` responses, while preserving OpenGraph previews. Optional viewer gates (email gate, shared password, or stakeholder login) can be enabled per room. See [Access Control & AI Privacy](https://dealportrait.com/docs/access-control-and-privacy/).

---

## Live Interactive Sample Rooms (No Signup Required)

Open any live room below to inspect real DealPortrait output. Scroll the responsive web room, adjust the calculators and role tabs, or press **F5** on desktop for fullscreen presentation slides:

- **Agency Retainer Proposal ([Formwerk Studio / TaktFleet](https://dealportrait.com/agency-retainer)):** Engineering squad retainer pitch with interactive scope builder, live pricing tiers, and F5 call slides.
- **Enterprise B2B SaaS Proposal ([Northern Clinics / Cluestate](https://dealportrait.com/northern-clinics)):** Multi-site healthcare AI rollout with live 6-clinic ROI estimator, Operations / CFO / IT Security tabs, and F5 slide mode.
- **Fractional Executive & Advisory Pitch ([Claire Vance Advisory / Brevik Treasury](https://dealportrait.com/fractional-advisory)):** 90-day scope configurator, ACV projection, and executive roadmap.

## Who DealPortrait Is Built For

DealPortrait is built for B2B sellers and technical GTM teams that want personalized, interactive proposals without burning design or engineering hours on every deal:

- **GTM Engineers & RevOps / Outbound Agencies:** Connect DealPortrait to Clay, n8n, Smartlead, Instantly, or HeyReach. Turn verified Master Offers into repeatable 1:1 ABM Buyer Rooms with `?u=` recipient tracking and Contact-Sheet QA.
- **Seed to Series B B2B SaaS Founders, AEs & Solutions Engineers:** Turn discovery call notes and pricing spreadsheets into CFO-ready interactive business cases. Present in fullscreen **F5 slide mode** on the live call and send the exact same URL afterward.
- **Boutique Consultancies, Agencies & Independent Consultants:** Compete against larger firms on €5k to €300k+ engagements using co-branded web rooms, live scope configurators, audit scorecards, and timestamped SHA-256 Acceptance Certificates.
- **Coding & GTM Agents (Claude Code, Cursor, Codex, OpenClaw, Antigravity):** Native CLI, hosted OAuth 2.1 MCP, and open `SKILL.md` playbooks give agents structured authoring, contrast/leak linting, and screenshot verification.

## Why Choose DealPortrait?

Different tools cover different stages of B2B selling. DealPortrait is built as dedicated infrastructure for the entire proposal-to-conversation loop: prospect research, interactive commercial rooms, live F5 presenting, deterministic ABM batching, and post-send engagement signals.

| What you need | Typical tools | Where DealPortrait fits |
| --- | --- | --- |
| General presentations and quick AI slides | Gamma, PowerPoint, Google Slides | Sales-specific interactive proposals with commercial logic, ROI math, and post-send engagement |
| Formal contracts and binding e-signatures | PandaDoc, Proposify, DocuSign | Interactive pre-contract selling, scope configuration, buying-committee tabs, and live call presenting |
| Digital Sales Rooms and deal collaboration | Trumpet, Aligned, Qwilr | Agent-operated CLI + MCP authoring, $0 AI token markup, dual-mode F5 call slides, and deterministic Blueprint batching |
| Document sharing and static data rooms | DocSend, Papermark | Co-branded, purpose-built interactive web proposals rather than uploaded PDF distribution |
| Hand-coded web proposals | DIY HTML on Vercel | Structured playbooks, visual post-generation editing, automated linting, private hosting, and forward signals without maintaining custom code |

### What makes DealPortrait different?

1. **Built for AI agents end-to-end:** Full CLI, hosted OAuth 2.1 MCP server, REST v1 API, and open Agent Skills let agents research prospects, draft or clone proposals, lint outputs, capture screenshots, and publish buyer rooms.
2. **Commercially grounded output:** Seller Offer Playbooks and the Document Vault keep your verified pricing and proof separate from prospect research, helping prevent hallucinations and source-client leaks.
3. **Dual-mode web room + F5 call slides:** One URL renders as a responsive mobile/desktop proposal with interactive ROI calculators, scope builders, and stakeholder tabs, and switches into fullscreen **F5 presentation slides** for live calls.
4. **Deterministic 1:1 ABM Blueprints:** Render account cohorts from validated `{{slot}}` schemas without additional LLM generation calls or layout drift.
5. **Built-in QA before sending:** Automated copy/contrast/leak linting, headless desktop/mobile screenshots, and Contact-Sheet previews catch errors before buyers see them.
6. **Human control in Visual Studio:** Non-technical founders and reps can inspect and edit any AI-generated block, headline, or calculator default directly in the browser.
7. **Signal-based forward detection without login walls:** Opaque `?u=` links and first-party engagement signals help spot likely internal forwards to Finance or leadership without forcing prospects through an email gate.

### Detailed Comparison Guides

- [DealPortrait vs. Trumpet](https://dealportrait.com/compare/dealportrait-vs-trumpet/)
- [DealPortrait vs. Qwilr](https://dealportrait.com/compare/dealportrait-vs-qwilr/)
- [DealPortrait vs. PandaDoc](https://dealportrait.com/compare/dealportrait-vs-pandadoc/)
- [DealPortrait vs. Proposify](https://dealportrait.com/compare/dealportrait-vs-proposify/)
- [DealPortrait vs. DocSend](https://dealportrait.com/compare/dealportrait-vs-docsend/)
- [DealPortrait vs. Papermark](https://dealportrait.com/compare/dealportrait-vs-papermark/)
- [DealPortrait vs. Gamma](https://dealportrait.com/compare/dealportrait-vs-gamma/)

## Plans & Pricing

All plans include Bring-Your-Own-AI CLI and MCP access with **$0 AI token markup** from DealPortrait and no seat minimums.

- **Free ($0/mo forever, no credit card):** 2 live published Buyer Rooms, 1 seat, full CLI + OAuth 2.1 MCP + open Agent Skills, Visual Studio, and F5 slide mode.
- **Pro ($39/mo monthly, or $31/mo billed annually):** Unlimited live Buyer Rooms, 1 custom publishing domain, real-time buyer alerts, `?u=` forward detection, and Q&A.
- **Studio ($99/mo monthly, or $79/mo billed annually):** 5 seats, white-label branding, custom domains, Batch Blueprint rendering, and Slack, Discord, Telegram, Email, and webhook alerts.
- **Scale ($249/mo monthly, or $199/mo billed annually):** 15 seats, RBAC, and dedicated database isolation.

See [dealportrait.com/pricing](https://dealportrait.com/pricing) for current plan details and annual savings.

## Frequently Asked Questions (FAQ)

### What is DealPortrait?
DealPortrait is an agent-native B2B sales proposal platform and Digital Sales Room (DSR). Developers, sales teams, and AI agents use the CLI, MCP server, or DealPortrait Studio to turn prospect URLs and discovery notes into co-branded interactive web proposals with live ROI math, stakeholder tabs, F5 presentation slides, and post-send engagement signals.

### Who should use DealPortrait?
DealPortrait is built for B2B SaaS teams, GTM engineers, RevOps and outbound agencies, boutique consultancies, fractional executives, and independent consultants selling personalized retainers, pilots, or complex B2B software where static PDFs fail to communicate commercial value.

### Is DealPortrait suitable for freelancers and small agencies?
Yes. Solo consultants and small agencies can start on the Free plan (2 live rooms, full CLI and MCP access) to ship bespoke, branded proposals with interactive scope and pricing tools without hiring designers or maintaining custom web pages.

### Which AI coding agents and assistants work with DealPortrait?
DealPortrait works with **Claude Code, Cursor, OpenAI Codex CLI, OpenClaw, Antigravity, Claude.ai, ChatGPT, and custom GTM workflows (Clay, n8n, CI/CD)**. Shell agents use this `dealportrait` CLI; GUI assistants connect via OAuth 2.1 to the hosted MCP server (`https://mcp.dealportrait.com/mcp` or `/mcp/core` for ChatGPT).

### Does DealPortrait charge AI credits or token markups?
No. DealPortrait does not add a per-token markup to AI usage. You use your existing AI assistant, model subscription, or API credentials to research prospects and draft proposal content (your model provider's own usage or subscription fees still apply). In addition, DealPortrait's Blueprint batch rendering is deterministic: once account-specific slot values are prepared, rendering Buyer Rooms requires no additional LLM generation call.

### What is a DealPortrait Blueprint?
A Blueprint is a reusable master proposal with predefined, validated `{{slot}}` variables. GTM teams can dry-run account data against a Blueprint schema and render multiple personalized Buyer Rooms with consistent design and commercial guardrails, making it well-suited for repeatable ABM and outbound campaigns.

### What is the difference between DealPortrait and an AI presentation generator?
An AI presentation generator focuses on creating generic slide layouts. DealPortrait is built around the full B2B selling experience: grounded Seller Playbooks, prospect Brand Kits, interactive ROI and scope widgets, buying-committee tabs, hosted Buyer Rooms, dual-mode F5 live call slides, and post-send engagement alerts.

### Does DealPortrait replace PandaDoc or DocuSign?
Not directly. DealPortrait focuses on pre-contract persuasion: presenting the offer, quantifying ROI, configuring scope, and aligning stakeholders. Dedicated e-signature and CLM platforms remain the right fit for formal legal redlining and binding contract execution, so teams often use both at complementary stages.

### Can DealPortrait be integrated into Clay and n8n?
Yes. DealPortrait exposes both CLI batch commands and a hosted REST v1 API (`POST https://mcp.dealportrait.com/v1/blueprints/{id}/render`) so Clay or n8n workflows can enrich an account, populate Blueprint slots, render a co-branded Buyer Room, and pass its unique `?u=` URL into outbound sequences.

### How does DealPortrait detect forwarded proposals?
DealPortrait uses opaque recipient-specific sharing codes (such as `?u=k7x`) and first-party visitor signals (visitor identifiers, device characteristics, server-side GeoIP/network data, session overlap, and filtering for known bots and email-security scanners) to classify subsequent visits as likely device switches, internal office forwards, or external forwards. Forward detection is signal-based rather than a guarantee of an individual's identity, as VPNs, network changes, or shared devices can affect classification. Buyers can open shared rooms without being forced through an email login wall.

### Are DealPortrait proposals indexed by Google or AI search engines?
No. Published Buyer Rooms are private sales experiences by default and are configured to discourage search indexing and unauthorized AI crawler access. Product discovery and buyer-content privacy are handled separately: AI assistants can still discover and use DealPortrait's public docs, CLI, MCP server, Agent Skills, and `llms.txt` index without accessing private client rooms.

### Can a non-technical sales rep edit an AI-generated proposal, or does it require coding?
No coding is required. While the CLI and MCP serve developers and AI agents, every generated draft opens directly in **DealPortrait Visual Studio**, where non-technical founders or sales reps can edit copy, adjust branding or calculator defaults, and publish without touching JSON or re-prompting an LLM.

## Documentation, Repositories & Discovery

- **CLI Documentation:** [dealportrait.com/docs/cli/](https://dealportrait.com/docs/cli/)
- **MCP Server & Setup Guide:** [dealportrait.com/docs/mcp-server/](https://dealportrait.com/docs/mcp-server/)
- **Open Agent Skills Guide:** [dealportrait.com/docs/agent-skills/](https://dealportrait.com/docs/agent-skills/)
- **Blueprints & 70/30 Cloning:** [dealportrait.com/docs/blueprints-and-cloning/](https://dealportrait.com/docs/blueprints-and-cloning/)
- **Clay Batch ABM API Playbook:** [dealportrait.com/docs/clay-batch-api/](https://dealportrait.com/docs/clay-batch-api/)
- **REST v1 OpenAPI 3.1 Spec:** [mcp.dealportrait.com/v1/openapi.json](https://mcp.dealportrait.com/v1/openapi.json) ([Docs](https://dealportrait.com/docs/rest-api/))
- **Agent Skills Repo:** [github.com/dealportrait/skills](https://github.com/dealportrait/skills)
- **Hosted MCP & Plugin Repo:** [github.com/dealportrait/dealportrait-mcp](https://github.com/dealportrait/dealportrait-mcp)
- **Official MCP Registry:** `com.dealportrait/mcp` ([Registry Entry](https://registry.modelcontextprotocol.io/v0.1/servers?search=com.dealportrait/mcp))
- **Glama MCP Connector (TDQS Grade A):** [glama.ai/mcp/connectors/com.dealportrait/mcp](https://glama.ai/mcp/connectors/com.dealportrait/mcp)
- **LLM Knowledge Indexes:** [dealportrait.com/llms.txt](https://dealportrait.com/llms.txt) | [dealportrait.com/llms-full.txt](https://dealportrait.com/llms-full.txt)
- **Support:** `hello@dealportrait.com`
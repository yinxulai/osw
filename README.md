<p align="center">
  <img src="./apps/docs/assets/brand/png/icon-256.png" width="128" height="128" alt="OSW" />
</p>

<h1 align="center">OSW</h1>

<p align="center">
  <strong>Put every LLM channel you own behind one local address. When one goes down, the next one takes over.</strong>
</p>

<p align="center">English | <a href="./README.zh-CN.md">简体中文</a></p>

<p align="center">
  <a href="https://github.com/yinxulai/osw/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/yinxulai/osw/ci.yml?branch=main&label=CI" alt="CI status" /></a>
  <a href="https://github.com/yinxulai/osw/actions/workflows/ci.yml"><img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/yinxulai/osw/badges/coverage.json" alt="Test coverage" /></a>
  <a href="https://github.com/yinxulai/osw/releases/latest"><img src="https://img.shields.io/github/v/release/yinxulai/osw?sort=semver" alt="Latest release" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue" alt="License: PolyForm Noncommercial 1.0.0" /></a>
  <a href="https://github.com/yinxulai/osw/releases"><img src="https://img.shields.io/github/downloads/yinxulai/osw/total" alt="Total downloads" /></a>
  <a href="https://github.com/yinxulai/osw/stargazers"><img src="https://img.shields.io/github/stars/yinxulai/osw" alt="GitHub stars" /></a>
  <a href="https://github.com/yinxulai/osw/commits/main"><img src="https://img.shields.io/github/last-commit/yinxulai/osw/main" alt="Last commit" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node.js >=22" />
  <img src="https://img.shields.io/badge/pnpm-12.14.0-orange" alt="pnpm 12.14.0" />
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey" alt="Platforms: macOS, Windows, Linux" />
</p>

<p align="center">
  <img src="./apps/docs/assets/x-post/x-cover.png" alt="Every model, one address: automatic failover across all your providers" />
</p>

OSW runs a proxy on your machine. You register all the channels you have — different providers, different accounts, different models — put them in the order you want them tried, and point every AI client at a single local address. From then on it does the work: identify the protocol, pick a channel, send the request, move on when a channel fails, and record exactly what happened.

Your client only ever sees the attempt that succeeded.

**OSW is short for One Switch.** The name is the product: one switch for every channel you own — one local address going in, one place to configure providers, and one handle to flip when a channel breaks.

---

## Features

- **One entry point, set up once.** Every client knows one local address. Providers, accounts and models change behind it; swapping any of them means editing OSW, not hunting through each tool's settings.
- **Failure is normal.** Network hiccups, connection timeouts, rate limits, exhausted quotas, dead keys and upstream 5xx are the expected case, not the exception — the request moves to the next channel automatically, and keeping you running is the product's job. A response that has already started streaming is never spliced together from a second channel: you get a failure, not a Frankenstein answer.
- **Pass through by default.** No protocol parsing, no rewriting, no conversion unless you explicitly ask for it. The safest and fastest request is the one the proxy barely touches.
- **Every request tells you the truth.** Which provider and model actually served it, which attempt succeeded, how long it took, how fast the first token arrived, tokens per second, how much of the prompt was cached — all of it stored and queryable.
- **Provider quirks without writing code.** Need to add a `User-Agent`, drop a header, or pin a field to `0.7`? Request rewrite rules do it, and the editor validates the change against a test case on the spot.
- **Local by default.** It binds `127.0.0.1`, keeps keys in the OS-encrypted store, and sends requests to nobody but the upstreams you configured. No account, no cloud sync, no relay — the one exception is the anonymous usage statistics, on by default and carrying no request content (see [apps/docs/specs/operations/telemetry.md](./apps/docs/specs/operations/telemetry.md)).
- **English and Chinese UI**, light / dark / follow-system themes, lives in the system tray, auto-launch at login, built-in updater.

---

## Install

Download the installer for your platform from the [latest release](https://github.com/yinxulai/osw/releases/latest). Every asset follows `OSW-<version>-<os>-<arch>.<ext>`, and each installer ships a matching `.sha256` file you can verify.

| Platform | Architecture | File to download |
| --- | --- | --- |
| macOS | Apple silicon | `OSW-<version>-mac-arm64.dmg` |
| macOS | Intel | `OSW-<version>-mac-x64.dmg` |
| Windows | x64 | `OSW-<version>-win-x64.exe` |
| Windows | ARM64 | `OSW-<version>-win-arm64.exe` |
| Linux | x64 | `OSW-<version>-linux-x86_64.AppImage` |
| Linux | ARM64 | `OSW-<version>-linux-arm64.AppImage` |

1. **macOS** — open the `.dmg` and drag **OSW** into *Applications*. Builds are ad-hoc signed and not notarized, so if macOS blocks the first launch, allow it under **System Settings → Privacy & Security**, or right-click the app in Finder and choose **Open**.
2. **Windows** — run the `.exe`. If SmartScreen warns about an unknown publisher, choose **More info → Run anyway**.
3. **Linux** — make the AppImage executable and run it:

   ```bash
   chmod +x OSW-*-linux-*.AppImage
   ./OSW-*-linux-*.AppImage
   ```

Once installed, OSW lives in the system tray and checks for updates itself. Windows and Linux download and install updates in place; on macOS the ad-hoc signature means it can only check for updates and open the DMG download page.

Next: [Up and running in three steps](#up-and-running-in-three-steps). For a feature-by-feature walkthrough, see the [`apps/docs`](./apps/docs) handbook (English and Chinese, a [Clarify](https://github.com/taicode-labs/clarify) site published to Cloudflare Workers).

### Docker

Run the headless CLI with the repository's `compose.yaml`:

```bash
docker compose up --build -d
```

The console listens at `http://127.0.0.1:9301` and the proxy at `http://127.0.0.1:9300`; the `osw-data` volume keeps databases, logs, and encrypted secrets. See [the CLI Docker guide](./apps/cli/README.md#docker) for the direct `docker run` command and security boundary.

Released images are also available from GitHub Container Registry at `ghcr.io/yinxulai/osw` for `linux/amd64` and `linux/arm64` (`latest` for stable, `next` for prereleases, plus exact version tags).

## Screenshots

The images below follow your GitHub theme and show the English interface.

Logical models: drag to set priority, and every model carries its own recent track record.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/01-logical-models.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/01-logical-models.png" />
  <img src="./snapshot/en/dark/01-logical-models.png" alt="Logical models: channel queue with live metrics" />
</picture>

Smart Routing: the header switches between a node graph and a plain rule table — two interchangeable modes for "which requests land in which channel group" — and every save is a version you can roll back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/02-smart-routing.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/02-smart-routing.png" />
  <img src="./snapshot/en/dark/02-smart-routing.png" alt="Smart Routing: node graph and request matching" />
</picture>

Request Logs: one row per request, expandable into the full execution detail and raw usage.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/03-request-logs.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/03-request-logs.png" />
  <img src="./snapshot/en/dark/03-request-logs.png" alt="Request Logs: per-attempt detail and usage" />
</picture>

Analytics: success rate, latency, TTFT, TPS, cache hits, model ranking, failure reasons.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/04-analytics.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/04-analytics.png" />
  <img src="./snapshot/en/dark/04-analytics.png" alt="Analytics: metric cards, usage distribution and model ranking" />
</picture>

Request Rewrite: stat cards, the rule list, and the templates behind **New rule**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/05-request-rewrite.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/05-request-rewrite.png" />
  <img src="./snapshot/en/dark/05-request-rewrite.png" alt="Request Rewrite: rule list and template menu" />
</picture>

Client Config: which clients already point at OSW and which still need editing, with the address and key to copy and the files each one touches — every generated change is versioned and reversible.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./snapshot/en/dark/06-client-config.png" />
  <source media="(prefers-color-scheme: light)" srcset="./snapshot/en/light/06-client-config.png" />
  <img src="./snapshot/en/dark/06-client-config.png" alt="Client Config: client list, copyable address and key, generated file versions" />
</picture>

## Up and running in three steps

### 1. Add a channel

Open **Model Management** → **New provider**. Fill in the name, API key, timeout, and the default endpoint for each protocol this provider speaks.

Then add the real model IDs under that provider (`gpt-4.1-mini`, `deepseek-reasoner`, `claude-sonnet-4`, …) and tick the protocols each one supports. A model that speaks several protocols still occupies a single row in the queue.

### 2. Order the queue

Go to **Logical Models** and drag the models you just added into the order you want them tried. Switch off whatever should sit out.

Things worth doing while you're here:

- Every row shows when that model last succeeded, how many consecutive failures it has, plus its TPS and TTFT — enough to decide who deserves to go first.
- Each logical model card has a **Failover** / **Manual** switch. In Manual mode the request is pinned to one upstream model: that row is marked as selected and the rest go on standby.
- To find out whether a channel actually works, use **Model Management** → **Connection test**, tick several channels and protocols and verify them concurrently. Each target receives one minimal real request, which may cost a little and will show up in the request logs.

### 3. Repoint your client

Step 2 of the setup guide is the reference sheet for this local service: the one address a client should point at, and the paths the service accepts. The address is built from the current listener and has a copy button — only **one** address is shown, and the other spelling (with or without `/v1`) is demoted to a sentence of explanation, because two addresses that differ by a single `/v1` sitting side by side is the most expensive mistake to make here. The accepted-path table is laid out in full — it is the reference sheet itself, so hiding it behind a "show me" row would only add a step.

The same step also answers the other half of the question: it embeds the **config editor** inline: pick a tool you use, then hit **Generate config** on the right of the **Config content** card header (it rewrites the config against the built-in default model) and **Save content** — **Discard edits** undoes it. A machine that already has a client installed can instead go to **Client Config** and hit **Generate & apply all**, and the app edits that client's own config file, keeping a restorable version beforehand.

The card itself carries nothing beyond that one address and a sentence explaining it. The API key and the model name are not values to copy: any non-empty string works for the key, and any non-empty name works as the model name, so neither belongs where it would read as "there are two values to copy here".

| Your client | Base URL |
| --- | --- |
| OpenAI compatible (Chat Completions / Responses) | `http://127.0.0.1:9300/v1` |
| Anthropic | `http://127.0.0.1:9300` |

> ⚠️ The trap everyone falls into: Anthropic clients append `/v1/messages` themselves, so the Base URL **stops at the port**. Add `/v1` and the request becomes `/v1/v1/messages`, which the proxy does not recognise — you get a 404.

The model name is up to you: `default`, or any non-empty name. OSW swaps it for the real model ID of whichever channel it selects. If your client insists on an API key, any placeholder will do — the real keys are injected per provider.

Check that the service is alive:

```bash
curl http://127.0.0.1:9300/v1/models
```

The listener host and port live in **Settings → Network → Local Listener**; save and the proxy moves to the new port.

## Under the hood

The rest of this page is the detail behind those promises — skim what you need, and the [handbook](./apps/docs) covers each area in full.

### Failover rules

| What happens upstream | What OSW does |
| --- | --- |
| Network error, connection timeout, streaming idle timeout | Try the next channel |
| `401`, `403` | Try the next channel, and count the failure against that provider |
| `408`, `429` | Try the next channel |
| `5xx` | Try the next channel |
| Any other `4xx` (a malformed request, say) | Returned to you as-is — another channel would not fix it |
| Breaks off after the response has started streaming to you | Aborts the request rather than splicing in another channel's output |

The defaults are 3 consecutive failures before a provider enters cooldown, a 30-second initial cooldown that grows with each failure up to 5 minutes, and a 30-second streaming idle timeout. All three live in **Settings → Reliability → Failover**.

### Supported protocols

| Protocol | Local path | Typical upstreams |
| --- | --- | --- |
| OpenAI Chat Completions | `/v1/chat/completions` | OpenAI, DeepSeek, Volcengine Ark, OpenRouter, Ollama — anything OpenAI compatible |
| OpenAI Responses | `/v1/responses` | Services that implement the Responses API |
| Anthropic Messages | `/v1/messages` | Claude and compatible services |

These paths are recognised with or without the `/v1` prefix. `GET /v1/models` is served locally and returns your model names; it is never forwarded upstream.

**About protocol conversion:** nothing is converted by default — requests pass through untouched, which is both the safest and the fastest behaviour. If you genuinely need a Claude client to talk to an OpenAI-only channel, turn conversion on for that endpoint binding. Conversion is a best-effort compatibility layer and some parameters may be lost; a single failover will only ever consider channels that match natively or that you have explicitly enabled conversion for.

### Smart Routing

This is the landing page after install, and it answers one question: **which requests belong to which channel group.** Two modes, switched from the page header — exactly one is in effect at a time, and neither rewrites the other's definition:

- **Workflow graph** (the default): draw the policy as a node graph.
  - Four ready-made policies you can drop straight onto the canvas: **Logical model hit** (use the requested model when it names a logical model, otherwise fall back to the default), **Route by user agent** (recognise Cursor or Claude CLI and split accordingly, everything else falls back), **LLM request complexity** (let a model judge difficulty and send the hard ones to the strong channel, the rest to the fast cheap one), and **JS script request handling** (a sandboxed script scores the request and buckets it).
  - Or build your own from nodes: input → protocol discovery → conditions → logical model selection → output. Each node does exactly one thing.
- **Rule table**: cheaper to read and write for simple cases — a list of rules read top to bottom, one condition and one landing each. The first rule that both matches and yields a landing wins, the row at the end is the fallback, and reprioritising is dragging a row where you want it. Conditions are the same kind the graph uses, so a policy never means one thing in one mode and something else in the other.

Both modes are versioned separately, and both cover the same everyday behaviour out of the box.

- **Test run** takes a real request body and shows which branch it takes and what each node produced; in rule mode it lists every rule as matched / not matched / disabled together with the live value of each condition. Nothing is forwarded upstream.
- Every save leaves a version behind, so a bad policy is one rollback away.

The built-in `default` logical model is the safety net: anything no policy matches ends up there.

### Request Rewrite

Maintain rules on the **Request Rewrite** page to smooth over small differences between providers:

- Two match conditions only: client protocol and upstream protocol. Leave them empty to apply everywhere — no protocol matrix to work out first.
- Actions run in the request or response stage. Headers can be set, appended or removed; JSON bodies can have values set, paths deleted, or strings replaced by literal or regular expression via `$.path`.
- A rule can be global (applies to every channel) or bound to specific models with an explicit execution order.
- The editor carries a test case, so you see the effect of a change immediately without sending a real request.

Three templates ship with it: **Override User-Agent** (defaults to `OSW/<version>`), **Drop a request header**, and **Set a request field**.

New rules are enabled; disable one from the list if you change your mind. Every change is a structured add/delete/replace and nothing ever executes a script. Response-stage actions only touch complete non-streaming JSON — the body of a streaming response is never rewritten.

## Data and privacy

- The proxy listens on `127.0.0.1` by default and does not expose itself to the local network.
- API keys are kept in the OS-encrypted store. Exporting providers has an **include plaintext API keys** switch that is on by default — an export carrying keys is a working credential, so pass it between your own devices and nowhere else.

Configuration, logs and request metadata live in one hidden directory in your home folder, and they are split into two SQLite files:

| File | Contents |
| --- | --- |
| `~/.osw/config-v1.db` | Providers, models, routing and rewrite rules — **your configuration, worth backing up** |
| `~/.osw/data-v1.db` | Request logs, captured bodies, usage and health state — **safe to delete**, you only lose history |

The development build uses `~/.osw-development` instead, so a dev instance never touches your real data.

A few more things worth knowing:

- **Body capture is on by default.** The full request, response and streamed content are stored locally, including both sides of any protocol conversion. Headers are redacted automatically (`authorization`, `x-api-key`, `cookie` and friends); bodies are not — which is exactly why it can debug any request, and why the logs may contain sensitive content. Bodies are kept for 7 days by default while the request records themselves are kept forever. Turn capture off, change the retention windows, or clear history from **Settings → Data → Request Logs**.
- To support very long contexts properly, neither the proxy nor body capture caps request size; the body is read into memory in full. Enormous bodies will cost real memory and disk. That is a deliberate trade-off in this version.
- There is no cloud sync, no account and no remote relay. Requests only go to the upstreams you configured.

## Not supported yet

Better to be clear about the edges than let you find them the hard way:

- No system-wide proxy — you change the Base URL in each AI tool yourself.
- No Gemini `/v1beta/models/*` endpoints.
- No team collaboration, multi-user permissions, cloud sync or remote access.
- A single request's failover only picks among channels that match the protocol natively or where you explicitly enabled conversion. It never guesses across protocols.

## Local development

Node.js 22+ and pnpm 12 are required (the exact version is pinned by `packageManager` in the root `package.json`, so `corepack` installs it for you):

```bash
pnpm install
pnpm dev
```

Useful commands:

```bash
pnpm dev             # dev session: Electron + the console dev server it loads
pnpm dev:all         # everything: the app plus the website and the docs site
pnpm dev:preview     # console only, for looking at the UI in a browser
pnpm dev:www         # marketing site only
pnpm dev:docs        # docs site only
pnpm typecheck       # TypeScript
pnpm lint            # ESLint plus the layering and package-boundary guards
pnpm test            # the whole test suite
pnpm build           # compile every package (no installers)
pnpm build:docs      # build the docs site (Clarify → static output)
pnpm deploy:docs     # publish apps/docs/output to Cloudflare Workers
pnpm release:mac     # build macOS arm64 / x64 installers
pnpm release:win     # build Windows arm64 / x64 installers
pnpm release:linux   # build Linux arm64 / x64 installers
```

The repository is a pnpm workspace: `packages/{contracts,core,console}` are libraries that can be consumed on their own, `packages/toolkit` holds the cross-package development scripts, `apps/app` is the desktop host, `apps/docs` is the end-user handbook (a bilingual Clarify site published to Cloudflare Workers; `pnpm dev:docs` to preview), and Turborepo runs the tasks. The stack is Electron + React + TypeScript + Vite + Drizzle ORM + SQLite.

Design goals, behaviour contracts and acceptance criteria have a single authority in [`apps/docs/specs/`](./apps/docs/specs/README.md); build and packaging details live in [packaging.md](./apps/docs/specs/platform/packaging.md). Verbatim upstream API references are kept in [`apps/docs/upstream/`](./apps/docs/upstream/). The layout of `apps/docs` itself (what each of `source/`, `specs/`, `upstream/` and `assets/` is for) is described in [`apps/docs/README.md`](./apps/docs/README.md).

## Sponsors

### Top-tier sponsor

<p align="center">
  <a href="https://www.qiniu.com">
    <img src="./packages/console/source/catalog/providers/qiniu/icon.light.svg" width="56" height="56" alt="Qiniu Cloud" />
  </a>
  <br />
  <a href="https://www.qiniu.com"><strong>Qiniu Cloud</strong></a>
</p>

Thanks to [Qiniu Cloud](https://www.qiniu.com) for sponsoring OSW at the top tier. Qiniu offers object storage, CDN and large-model inference among its cloud services, and its AI inference service ships as a built-in provider preset in OSW — pick Qiniu under **Model Management**, paste an API key, and it works out of the box.

---

## Feedback

Issues and ideas are welcome in [Issues](https://github.com/yinxulai/osw/issues). The version number, operating system, protocol and a redacted runtime log go a long way — but please **do not** paste API keys, full prompts or other sensitive content.

For questions, ideas and day-to-day chat, join the community on [Discord](https://discord.gg/7TcyC2Bmy).

---

## Contributors

[![Contributors](https://contrib.rocks/image?repo=yinxulai/osw)](https://github.com/yinxulai/osw/graphs/contributors)

Thanks to everyone who has put work into OSW — code, bug reports, ideas and documentation fixes all count.

---

## License

OSW is released under the [PolyForm Noncommercial License 1.0.0](./LICENSE).

- **Personal and other noncommercial use is free.** Research, study, hobby projects, and use by charitable, educational, public research, public safety or health, environmental and government organizations are all permitted purposes.
- **Commercial use is not allowed.** For commercial licensing, contact the author.
- **The license travels with the code.** Anyone who receives a copy — modified or not — must also receive the license text and the `Required Notice:` line in [`LICENSE`](./LICENSE). The project may not be sublicensed or relicensed under other terms.

---

## Friends

- [LINUX DO](https://linux.do/) — a Chinese community for developers and open-source projects.

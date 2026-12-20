# @one-switch/cli

Run [OSW](https://github.com/yinxulai/osw) from a terminal: a local proxy that puts every LLM channel you own behind one address, with ordering, failover and request logs.

OSW is short for **One Switch**. The desktop app lives in the same repository; this package is the command-line host and drives the exact same service, the exact same data and the exact same SQLite files. Only the way it is started differs.

## Requirements

Node.js **>= 22**. The CLI stores data in SQLite via the built-in `node:sqlite` module, so there is no native dependency to compile — and no fallback: on an older Node it prints an upgrade hint and exits.

## Usage

```sh
npx @one-switch/cli            # same as `osw start`
npm install -g @one-switch/cli # installs the `osw` command
```

| Command | Description |
| --- | --- |
| `osw start` | Start the proxy and the management service; `--web` also serves the console |
| `osw stop` | Stop the instance started by this CLI |
| `osw status` | Print state, listen addresses, data directory and version; `--json` for machine-readable output |
| `osw version` | Print the version (same source as `--version`) |

With no subcommand, `osw` behaves like `osw start`. `Ctrl+C` triggers a graceful shutdown. Exit codes are fixed: `0` success (including "was not running"), `1` runtime failure, `2` usage error.

The data directory is `~/.osw` (`~/.osw-development` in development builds), shared with the desktop app. One instance per data directory: `start` refuses to run a second one rather than taking over an existing listener and its database.

## Docker

Released versions are published to GitHub Container Registry as `ghcr.io/yinxulai/osw`. `latest` tracks stable releases, `next` tracks prereleases, and every release keeps its exact version tag. The published images support `linux/amd64` and `linux/arm64`:

```sh
docker pull ghcr.io/yinxulai/osw:latest
```

The repository also includes a multi-stage `Dockerfile` and a `compose.yaml` that build and run the current checkout:

```sh
docker compose up --build -d
```

The console is then available at `http://127.0.0.1:9301` and the proxy at `http://127.0.0.1:9300`. Configuration, logs, SQLite databases, and encrypted secrets persist in the `osw-data` named volume mounted at `/data`.

To run the published image directly:

```sh
docker run --rm \
  -p 127.0.0.1:9300:9300 \
  -p 127.0.0.1:9301:9301 \
  -v osw-data:/data \
  ghcr.io/yinxulai/osw:latest
```

To build the current checkout locally instead:

```sh
docker build -t osw:local .
```

The image entrypoint is `osw`, so other commands work the same way:

```sh
docker run --rm -v osw-data:/data osw:local status --data-dir /data --json
docker run --rm osw:local --help
```

The default command binds both listeners to `0.0.0.0` **inside the container** and stores data in `/data`. The Compose file deliberately publishes both ports to the host's `127.0.0.1` only. Keep that host binding: the console only receives its per-launch management token when the request's `Host` is loopback, and the proxy itself has no caller authentication.

## Notes

- The console is served from the same port as the management API; `--no-web` turns hosting off but keeps the API.
- `--management-host` controls the management listener and defaults to `127.0.0.1`. Docker uses `0.0.0.0` so published ports can reach the container; do not expose that host port directly to an untrusted network.
- When listening on a non-loopback address the CLI warns on stderr — the **proxy** port has no authentication, so anyone on the LAN can read and write through it. Use `custom` outbound proxy settings if you need one; the CLI has no OS proxy resolution.
- Diagnostics (`--json` payloads excluded) stay in English on stderr so stdout remains parseable.

## License

[PolyForm Noncommercial 1.0.0](./LICENSE) — required notice: Copyright (c) 2026 yinxulai (https://github.com/yinxulai/osw).

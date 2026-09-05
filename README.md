# Renpho MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that provides access to body composition data from Renpho smart scales. Query your weight, body fat, muscle mass, and other health metrics directly from Claude, Cursor, or any MCP-compatible client.

## Features

- **Body Composition Data**: Weight, BMI, body fat %, muscle mass, water %, bone mass, visceral fat, metabolic age, BMR, and more
- **Weight Trends**: Track changes over customizable time periods (7-365 days)
- **Health Classifications**: Automatic BMI, body fat, and visceral fat category assessments
- **Measurement History**: Access historical measurements with date filtering
- **Multi-table discovery**: Scans all linked Renpho scale tables and fails closed when multiple users cannot be selected safely
- **Privacy-preserving diagnostics**: Reports aggregate sync counts, status, and timestamps without emitting profile details, identifiers, device MAC addresses, or other users' measurements
- **Hardened transport**: Supports mounted secret files, bounded API responses, request timeouts, a server-side tool allowlist, and redacted stderr logging

## Requirements

- Node.js 22.13+
- A [Renpho Health](https://renpho.com) account with connected smart scale
- **Important**: This works with the **Renpho Health** app (blue icon), not the legacy Renpho app

## Installation

```bash
git clone https://github.com/andr-canandr/renpho-mcp-server.git
cd renpho-mcp-server
corepack enable
pnpm install --frozen-lockfile
pnpm build
```

### Container Image

Validated `main` commits are published to GHCR for `linux/amd64` using the full
Git commit as the tag. No floating `latest` tag is published:

```bash
docker pull ghcr.io/andr-canandr/renpho-mcp-server:<full-commit-sha>
```

Production deployments should resolve that tag once and pin the resulting
image digest:

```bash
docker pull ghcr.io/andr-canandr/renpho-mcp-server@sha256:<image-digest>
```

The image runs the stdio MCP server as a non-root user. Mount credential files
read-only and set `RENPHO_EMAIL_FILE` and `RENPHO_PASSWORD_FILE`; do not bake
credentials or a `.env` file into an image.

## Configuration

Create a `.env` file (or set environment variables):

```bash
RENPHO_EMAIL=your-email@example.com
RENPHO_PASSWORD=your-password
RENPHO_ENABLED_TOOLS=get_latest_measurement,get_body_composition,get_weight_trend,get_measurements
```

For containers or service managers, credentials can instead be mounted as files. If a file variable is set, it takes precedence over the corresponding inline variable:

```bash
RENPHO_EMAIL_FILE=/run/secrets/renpho_email
RENPHO_PASSWORD_FILE=/run/secrets/renpho_password
```

Secret files must exist and contain a non-empty value. A trailing newline or whitespace from secret mounting is removed. Configuration errors identify only the environment variable, not the secret value or file path.

The default tool allowlist is exactly:

```text
get_latest_measurement,get_body_composition,get_weight_trend,get_measurements
```

Set `RENPHO_ENABLED_TOOLS` to a comma-separated subset of the tools below. Unknown names and empty selections are rejected. Profile, internal-identifier, diagnostic, cache-control, and health tools are opt-in because they either expose additional account information or expand the server's callable surface.

Renpho requests are bounded by `RENPHO_REQUEST_TIMEOUT_MS` (default `20000`, allowed `1000`-`120000`) and `RENPHO_MAX_RESPONSE_BYTES` (default `5242880`, allowed `1024`-`52428800`). Both login and authenticated requests use these limits.

### Claude Code

Add to your MCP settings (`~/.claude/settings.json` or project `.claude/settings.json`):

```json
{
  "mcpServers": {
    "renpho": {
      "command": "node",
      "args": ["/path/to/renpho-mcp-server/dist/index.js"],
      "env": {
        "RENPHO_EMAIL_FILE": "/run/secrets/renpho_email",
        "RENPHO_PASSWORD_FILE": "/run/secrets/renpho_password"
      }
    }
  }
}
```

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "renpho": {
      "command": "node",
      "args": ["/path/to/renpho-mcp-server/dist/index.js"],
      "env": {
        "RENPHO_EMAIL_FILE": "/run/secrets/renpho_email",
        "RENPHO_PASSWORD_FILE": "/run/secrets/renpho_password"
      }
    }
  }
}
```

## Available Tools

| Tool                     | Default            | Description                                                        |
| ------------------------ | ------------------ | ------------------------------------------------------------------ |
| `get_latest_measurement` | Enabled            | Most recent body composition reading selected for the current user |
| `get_body_composition`   | Enabled            | Detailed composition with health classifications                   |
| `get_weight_trend`       | Enabled            | Weight change analysis over N days                                 |
| `get_measurements`       | Enabled            | Historical measurements with date filtering                        |
| `get_current_user`       | Opt-in, sensitive  | User profile information, including account name and email         |
| `get_scale_users`        | Opt-in, sensitive  | Internal scale-user IDs and Renpho table mappings                  |
| `get_sync_diagnostics`   | Opt-in, diagnostic | Aggregate synchronization counts, status, and timestamps           |
| `refresh_data`           | Opt-in             | Clear caches and force a fresh Renpho session                      |
| `health_check`           | Opt-in             | Verify API connectivity without returning email or raw errors      |

## Example Usage

Once configured, ask Claude:

- "What's my current weight and body composition?"
- "Show my weight trend over the last 90 days"
- "How has my body fat percentage changed this year?"
- "Get my last 10 measurements"
- "Run sync diagnostics for the last 7 days" (when explicitly enabled)
- "Refresh Renpho data and re-check my latest measurement" (when explicitly enabled)

## Technical Notes

- Uses the Renpho Health API (`cloud.renpho.com`), not the legacy API
- Implements AES-128-ECB encryption for API communication
- Handles JavaScript BigInt precision for large user IDs
- Scans all discovered Renpho scale tables and scale-user IDs before selecting measurements for the current user
- Preserves direct user bindings and the single-scale-user fallback; when multiple scale users exist without a direct binding, measurement selection fails closed rather than returning another user's data
- Keeps sync diagnostics aggregate-only; hidden or other users' body measurements are not formatted into MCP output
- Caches authentication tokens (50 min) and measurements (5 min) to reduce API calls
- Writes structured logs exclusively to stderr so stdout remains reserved for MCP stdio; errors omit stacks, response bodies, credentials, tokens, and low-level network details

## Known Wi-Fi Scale Sync Caveat

Some Wi-Fi scales appear to upload measurements that are not immediately bound to the expected Renpho user until the mobile app performs additional sync logic. If an account has exactly one linked scale user, the server can use that association as a fallback. If an account has multiple linked scale users and no direct binding, the server returns a safe ambiguity error instead of choosing the first user. The opt-in `get_sync_diagnostics` and `refresh_data` tools can help confirm aggregate synchronization state.

## Privacy

- Credentials are used by this server to authenticate with Renpho's fixed `https://cloud.renpho.com` API endpoint. Prefer mounted secret files for deployed environments.
- Measurement and profile tool outputs are returned through MCP and may be sent by your MCP client to its configured model provider. Review that provider's privacy and retention settings before enabling tools or requesting health data.
- Authentication and measurement data are cached only in process memory. Structured logs are sent to stderr with sanitized errors and no response bodies or credentials.
- Renpho API communication uses HTTPS.

## Credits

API reverse engineering based on [RenphoGarminSync-CLI](https://github.com/forkerer/RenphoGarminSync-CLI) by forkerer.

## License

MIT

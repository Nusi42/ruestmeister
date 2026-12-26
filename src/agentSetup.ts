/**
 * The "Copy setup for…" snippets on the Settings card: the exact
 * configuration each MCP client needs to reach this app's endpoint. Client
 * names are product names (never translated); the snippets are machine
 * text. Clients that speak Streamable HTTP get the URL and the bearer
 * header directly; one that only speaks stdio goes through `mcp-remote`.
 */
export type AgentClient = {
  name: string;
  /** Where the snippet goes, in the client's own words. */
  where: string;
  snippet: (url: string, token: string) => string;
};

const bearer = (token: string) => `Bearer ${token}`;

export const AGENT_CLIENTS: readonly AgentClient[] = [
  {
    name: "Claude Code",
    where: "terminal",
    snippet: (url, token) =>
      `claude mcp add --transport http ruestmeister ${url} --header "Authorization: ${bearer(token)}"`,
  },
  {
    name: "Claude Desktop",
    where: "claude_desktop_config.json",
    snippet: (url, token) =>
      JSON.stringify(
        {
          mcpServers: {
            ruestmeister: {
              command: "npx",
              args: ["-y", "mcp-remote", url, "--header", `Authorization: ${bearer(token)}`],
            },
          },
        },
        null,
        2,
      ),
  },
  {
    name: "Cursor",
    where: ".cursor/mcp.json",
    snippet: (url, token) =>
      JSON.stringify(
        { mcpServers: { ruestmeister: { url, headers: { Authorization: bearer(token) } } } },
        null,
        2,
      ),
  },
  {
    name: "VS Code",
    where: ".vscode/mcp.json",
    snippet: (url, token) =>
      JSON.stringify(
        {
          servers: {
            ruestmeister: { type: "http", url, headers: { Authorization: bearer(token) } },
          },
        },
        null,
        2,
      ),
  },
  {
    name: "Codex",
    where: "~/.codex/config.toml",
    snippet: (url, token) =>
      `[mcp_servers.ruestmeister]\nurl = "${url}"\nhttp_headers = { Authorization = "${bearer(token)}" }`,
  },
  {
    name: "Gemini CLI",
    where: "~/.gemini/settings.json",
    snippet: (url, token) =>
      JSON.stringify(
        {
          mcpServers: { ruestmeister: { httpUrl: url, headers: { Authorization: bearer(token) } } },
        },
        null,
        2,
      ),
  },
];

export function agentUrl(port: number): string {
  return `http://127.0.0.1:${port}/mcp`;
}

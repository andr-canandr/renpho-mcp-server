import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  DEFAULT_ENABLED_TOOLS,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_REQUEST_TIMEOUT_MS,
  type RenphoToolName,
  VALID_TOOL_NAMES,
} from "../src/config.js";
import { createServer } from "../src/index.js";

async function listRegisteredTools(
  enabledTools: ReadonlySet<RenphoToolName>,
): Promise<string[]> {
  const server = createServer({
    email: "test@example.com",
    password: "password",
    enabledTools,
    requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
    logLevel: "error",
  });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    const response = await client.listTools();
    return response.tools.map((tool) => tool.name);
  } finally {
    await client.close();
    await server.close().catch(() => undefined);
  }
}

test("createServer registers only the safe default tools", async () => {
  const tools = await listRegisteredTools(
    new Set<RenphoToolName>(DEFAULT_ENABLED_TOOLS),
  );

  assert.deepEqual(tools, [...DEFAULT_ENABLED_TOOLS]);
});

test("createServer makes every valid optional tool explicitly available", async () => {
  const tools = await listRegisteredTools(
    new Set<RenphoToolName>(VALID_TOOL_NAMES),
  );

  assert.deepEqual(new Set(tools), new Set(VALID_TOOL_NAMES));
});

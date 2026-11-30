import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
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
): Promise<Tool[]> {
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
    return response.tools;
  } finally {
    await client.close();
    await server.close().catch(() => undefined);
  }
}

test("createServer registers only the safe default tools", async () => {
  const tools = await listRegisteredTools(
    new Set<RenphoToolName>(DEFAULT_ENABLED_TOOLS),
  );

  assert.deepEqual(
    tools.map((tool) => tool.name),
    [...DEFAULT_ENABLED_TOOLS],
  );
});

test("createServer makes every valid optional tool explicitly available", async () => {
  const tools = await listRegisteredTools(
    new Set<RenphoToolName>(VALID_TOOL_NAMES),
  );

  assert.deepEqual(
    new Set(tools.map((tool) => tool.name)),
    new Set(VALID_TOOL_NAMES),
  );
});

test("tool schemas preserve numeric bounds and optional defaults", async () => {
  const tools = await listRegisteredTools(
    new Set<RenphoToolName>(VALID_TOOL_NAMES),
  );

  for (const [name, field, minimum, maximum, defaultValue] of [
    ["get_weight_trend", "days", 1, 365, 30],
    ["get_measurements", "days", 1, 365, 30],
    ["get_measurements", "limit", 1, 500, 100],
    ["get_sync_diagnostics", "days", 1, 30, 7],
  ] as const) {
    const schema = tools.find((tool) => tool.name === name)?.inputSchema;
    assert.ok(schema);
    const property = schema.properties?.[field] as Record<string, unknown>;
    assert.ok(property);
    assert.equal(property.type, "number");
    assert.equal(property.minimum, minimum);
    assert.equal(property.maximum, maximum);
    assert.equal(property.default, defaultValue);
    assert.equal(schema.required?.includes(field) ?? false, false);
  }
});

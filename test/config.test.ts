import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_ENABLED_TOOLS,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_REQUEST_TIMEOUT_MS,
  loadConfig,
  VALID_TOOL_NAMES,
} from "../src/config.js";

const inlineCredentials = {
  RENPHO_EMAIL: "inline@example.com",
  RENPHO_PASSWORD: "inline-password",
};

test("loadConfig prefers secret files and trims trailing whitespace", async () => {
  const directory = await mkdtemp(join(tmpdir(), "renpho-config-"));
  const emailFile = join(directory, "email");
  const passwordFile = join(directory, "password");
  await writeFile(emailFile, "file@example.com\n");
  await writeFile(passwordFile, "file-password\r\n");

  try {
    const config = loadConfig({
      ...inlineCredentials,
      RENPHO_EMAIL_FILE: emailFile,
      RENPHO_PASSWORD_FILE: passwordFile,
    });

    assert.equal(config.email, "file@example.com");
    assert.equal(config.password, "file-password");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("loadConfig reports an unreadable secret file without exposing its path", () => {
  const secretPath = "/tmp/PRIVATE_SECRET_PATH_SENTINEL";

  assert.throws(
    () =>
      loadConfig({
        ...inlineCredentials,
        RENPHO_PASSWORD_FILE: secretPath,
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /RENPHO_PASSWORD_FILE/);
      assert.doesNotMatch(error.message, /PRIVATE_SECRET_PATH_SENTINEL/);
      assert.doesNotMatch(error.message, /inline-password/);
      return true;
    },
  );
});

test("loadConfig rejects an empty secret file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "renpho-config-empty-"));
  const passwordFile = join(directory, "password");
  await writeFile(passwordFile, "\n");

  try {
    assert.throws(
      () =>
        loadConfig({
          ...inlineCredentials,
          RENPHO_PASSWORD_FILE: passwordFile,
        }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /RENPHO_PASSWORD_FILE/);
        assert.doesNotMatch(error.message, /inline-password/);
        return true;
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("loadConfig uses the safe default tool allowlist and request limits", () => {
  const config = loadConfig(inlineCredentials);

  assert.deepEqual(
    [...config.enabledTools],
    [
      "get_latest_measurement",
      "get_body_composition",
      "get_weight_trend",
      "get_measurements",
    ],
  );
  assert.deepEqual([...DEFAULT_ENABLED_TOOLS], [...config.enabledTools]);
  assert.equal(config.requestTimeoutMs, DEFAULT_REQUEST_TIMEOUT_MS);
  assert.equal(config.maxResponseBytes, DEFAULT_MAX_RESPONSE_BYTES);
  assert.deepEqual(
    [...VALID_TOOL_NAMES],
    [
      "get_latest_measurement",
      "get_body_composition",
      "get_weight_trend",
      "get_measurements",
      "get_current_user",
      "get_scale_users",
      "get_sync_diagnostics",
      "refresh_data",
      "health_check",
    ],
  );
});

test("loadConfig accepts an explicit valid tool allowlist", () => {
  const config = loadConfig({
    ...inlineCredentials,
    RENPHO_ENABLED_TOOLS: "health_check, get_sync_diagnostics",
  });

  assert.deepEqual(
    [...config.enabledTools],
    ["health_check", "get_sync_diagnostics"],
  );
});

test("loadConfig rejects empty and unknown tool selections", () => {
  assert.throws(
    () => loadConfig({ ...inlineCredentials, RENPHO_ENABLED_TOOLS: "" }),
    /RENPHO_ENABLED_TOOLS/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...inlineCredentials,
        RENPHO_ENABLED_TOOLS: "get_measurements,unknown_tool",
      }),
    /RENPHO_ENABLED_TOOLS contains an unknown tool name/,
  );
});

test("loadConfig rejects request limits outside their bounds", () => {
  assert.throws(
    () =>
      loadConfig({
        ...inlineCredentials,
        RENPHO_REQUEST_TIMEOUT_MS: "999",
      }),
    /RENPHO_REQUEST_TIMEOUT_MS/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...inlineCredentials,
        RENPHO_MAX_RESPONSE_BYTES: "not-a-number",
      }),
    /RENPHO_MAX_RESPONSE_BYTES/,
  );
});

import { readFileSync } from "node:fs";

export const VALID_TOOL_NAMES = [
  "get_latest_measurement",
  "get_body_composition",
  "get_weight_trend",
  "get_measurements",
  "get_current_user",
  "get_scale_users",
  "get_sync_diagnostics",
  "refresh_data",
  "health_check",
] as const;

export type RenphoToolName = (typeof VALID_TOOL_NAMES)[number];

export const DEFAULT_ENABLED_TOOLS = [
  "get_latest_measurement",
  "get_body_composition",
  "get_weight_trend",
  "get_measurements",
] as const satisfies readonly RenphoToolName[];

export const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
export const MIN_REQUEST_TIMEOUT_MS = 1_000;
export const MAX_REQUEST_TIMEOUT_MS = 120_000;
export const MIN_MAX_RESPONSE_BYTES = 1_024;
export const MAX_MAX_RESPONSE_BYTES = 50 * 1024 * 1024;

export interface RenphoConfig {
  email: string;
  password: string;
  enabledTools: ReadonlySet<RenphoToolName>;
  requestTimeoutMs: number;
  maxResponseBytes: number;
  logLevel: string;
}

function readSecret(
  env: NodeJS.ProcessEnv,
  valueVariable: "RENPHO_EMAIL" | "RENPHO_PASSWORD",
  fileVariable: "RENPHO_EMAIL_FILE" | "RENPHO_PASSWORD_FILE",
): string {
  const filePath = env[fileVariable];

  if (filePath !== undefined) {
    if (filePath.length === 0) {
      throw new Error(
        `${fileVariable} must reference a readable, non-empty file`,
      );
    }

    let value: string;
    try {
      value = readFileSync(filePath, "utf8").replace(/\s+$/, "");
    } catch {
      throw new Error(
        `${fileVariable} must reference a readable, non-empty file`,
      );
    }

    if (value.length === 0) {
      throw new Error(
        `${fileVariable} must reference a readable, non-empty file`,
      );
    }

    return value;
  }

  const value = env[valueVariable];
  if (!value) {
    throw new Error(
      `${valueVariable} or ${fileVariable} environment variable is required`,
    );
  }

  return value;
}

function parseEnabledTools(
  value: string | undefined,
): ReadonlySet<RenphoToolName> {
  if (value === undefined) {
    return new Set(DEFAULT_ENABLED_TOOLS);
  }

  const selections = value.split(",").map((selection) => selection.trim());
  if (selections.length === 0 || selections.some((selection) => !selection)) {
    throw new Error(
      "RENPHO_ENABLED_TOOLS must contain one or more comma-separated tool names",
    );
  }

  const validTools = new Set<string>(VALID_TOOL_NAMES);
  const unknownTools = selections.filter(
    (selection) => !validTools.has(selection),
  );
  if (unknownTools.length > 0) {
    throw new Error("RENPHO_ENABLED_TOOLS contains an unknown tool name");
  }

  return new Set(selections as RenphoToolName[]);
}

function parseBoundedInteger(
  env: NodeJS.ProcessEnv,
  variable: string,
  defaultValue: number,
  minimum: number,
  maximum: number,
): number {
  const rawValue = env[variable];
  if (rawValue === undefined) return defaultValue;

  if (!/^\d+$/.test(rawValue)) {
    throw new Error(`${variable} must be a positive integer`);
  }

  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${variable} must be between ${minimum} and ${maximum}`);
  }

  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): RenphoConfig {
  return {
    email: readSecret(env, "RENPHO_EMAIL", "RENPHO_EMAIL_FILE"),
    password: readSecret(env, "RENPHO_PASSWORD", "RENPHO_PASSWORD_FILE"),
    enabledTools: parseEnabledTools(env.RENPHO_ENABLED_TOOLS),
    requestTimeoutMs: parseBoundedInteger(
      env,
      "RENPHO_REQUEST_TIMEOUT_MS",
      DEFAULT_REQUEST_TIMEOUT_MS,
      MIN_REQUEST_TIMEOUT_MS,
      MAX_REQUEST_TIMEOUT_MS,
    ),
    maxResponseBytes: parseBoundedInteger(
      env,
      "RENPHO_MAX_RESPONSE_BYTES",
      DEFAULT_MAX_RESPONSE_BYTES,
      MIN_MAX_RESPONSE_BYTES,
      MAX_MAX_RESPONSE_BYTES,
    ),
    logLevel: env.LOG_LEVEL || "info",
  };
}

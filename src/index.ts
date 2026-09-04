#!/usr/bin/env node

import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";
import { RenphoApiError, RenphoApiService } from "./services/renpho-api.js";
import { loadConfig, type RenphoConfig } from "./config.js";
import {
  formatUser,
  formatMeasurement,
  formatBodyComposition,
  formatWeightTrend,
  formatMeasurementList,
  formatScaleUsers,
  formatSyncDiagnostics,
} from "./utils/formatting.js";

loadDotenv({ quiet: true });

const SERVER_VERSION = "1.2.0";
const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;

type LogLevel = keyof typeof LOG_LEVELS;

interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

function createLogger(configuredLevel: string): Logger {
  const threshold = LOG_LEVELS[configuredLevel as LogLevel] ?? LOG_LEVELS.info;

  const write = (
    level: LogLevel,
    message: string,
    fields: Record<string, unknown> = {},
  ): void => {
    if (LOG_LEVELS[level] < threshold) return;
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        message,
        ...fields,
      }),
    );
  };

  return {
    info: (message, fields) => write("info", message, fields),
    error: (message, fields) => write("error", message, fields),
  };
}

function safeToolError(error: unknown, operation: string): RenphoApiError {
  if (error instanceof RenphoApiError) return error;
  return new RenphoApiError(`${operation} failed`);
}

function throwToolError(
  logger: Logger,
  operation: string,
  error: unknown,
): never {
  const safeError = safeToolError(error, operation);
  logger.error("Renpho tool request failed", {
    operation,
    error: safeError.message,
  });
  throw safeError;
}

export function createServer(config: RenphoConfig): McpServer {
  const logger = createLogger(config.logLevel);
  const renphoApi = new RenphoApiService(config.email, config.password, {
    requestTimeoutMs: config.requestTimeoutMs,
    maxResponseBytes: config.maxResponseBytes,
  });
  const server = new McpServer({
    name: "renpho-mcp-server",
    version: SERVER_VERSION,
  });

  if (config.enabledTools.has("get_current_user")) {
    server.tool(
      "get_current_user",
      "Get current Renpho user information",
      async () => {
        try {
          const user = await renphoApi.getCurrentUser();
          return {
            content: [
              {
                type: "text" as const,
                text: formatUser(user),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_current_user", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_scale_users")) {
    server.tool(
      "get_scale_users",
      "Get linked Renpho scale-user IDs and table mappings discovered from the account",
      async () => {
        try {
          const scaleUsers = await renphoApi.getScaleUsers();
          return {
            content: [
              {
                type: "text" as const,
                text: formatScaleUsers(scaleUsers),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_scale_users", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_latest_measurement")) {
    server.tool(
      "get_latest_measurement",
      "Get the most recent body composition measurement from Renpho scale",
      async () => {
        try {
          const measurement = await renphoApi.getLatestMeasurement();
          if (!measurement) {
            return {
              content: [
                {
                  type: "text" as const,
                  text: "No measurements found.",
                },
              ],
            };
          }
          return {
            content: [
              {
                type: "text" as const,
                text: formatMeasurement(measurement),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_latest_measurement", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_body_composition")) {
    server.tool(
      "get_body_composition",
      "Get detailed body composition analysis with health classifications",
      async () => {
        try {
          const composition = await renphoApi.getBodyComposition();
          if (!composition) {
            return {
              content: [
                {
                  type: "text" as const,
                  text: "No body composition data available.",
                },
              ],
            };
          }
          return {
            content: [
              {
                type: "text" as const,
                text: formatBodyComposition(composition),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_body_composition", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_weight_trend")) {
    server.tool(
      "get_weight_trend",
      {
        days: z
          .number()
          .min(1)
          .max(365)
          .default(30)
          .describe("Number of days to analyze (default: 30)"),
      },
      async ({ days }: { days: number }) => {
        try {
          const trend = await renphoApi.getWeightTrend(days);
          if (!trend) {
            return {
              content: [
                {
                  type: "text" as const,
                  text: `No weight data available for the past ${days} days.`,
                },
              ],
            };
          }
          return {
            content: [
              {
                type: "text" as const,
                text: formatWeightTrend(trend),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_weight_trend", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_measurements")) {
    server.tool(
      "get_measurements",
      {
        days: z
          .number()
          .min(1)
          .max(365)
          .default(30)
          .describe("Number of days to retrieve (default: 30)"),
        limit: z
          .number()
          .min(1)
          .max(500)
          .default(100)
          .describe("Maximum number of measurements (default: 100)"),
      },
      async ({ days, limit }: { days: number; limit: number }) => {
        try {
          const startTimestamp = Math.floor(
            (Date.now() - days * 24 * 60 * 60 * 1000) / 1000,
          );
          const measurements = await renphoApi.getMeasurements(
            undefined,
            startTimestamp,
            limit,
          );
          return {
            content: [
              {
                type: "text" as const,
                text: formatMeasurementList(measurements),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_measurements", error);
        }
      },
    );
  }

  if (config.enabledTools.has("get_sync_diagnostics")) {
    server.tool(
      "get_sync_diagnostics",
      {
        days: z
          .number()
          .min(1)
          .max(30)
          .default(7)
          .describe(
            "How many recent days to inspect for synchronization status (default: 7)",
          ),
      },
      async ({ days }: { days: number }) => {
        try {
          const diagnostics = await renphoApi.getSyncDiagnostics(days);
          return {
            content: [
              {
                type: "text" as const,
                text: formatSyncDiagnostics(diagnostics),
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "get_sync_diagnostics", error);
        }
      },
    );
  }

  if (config.enabledTools.has("refresh_data")) {
    server.tool(
      "refresh_data",
      "Clear Renpho auth and measurement caches and re-fetch account state",
      async () => {
        try {
          renphoApi.invalidateCaches();
          await renphoApi.getCurrentUser();
          return {
            content: [
              {
                type: "text" as const,
                text: "Renpho cache cleared and session refreshed.",
              },
            ],
          };
        } catch (error) {
          throwToolError(logger, "refresh_data", error);
        }
      },
    );
  }

  if (config.enabledTools.has("health_check")) {
    server.tool(
      "health_check",
      "Check the health status of the Renpho MCP server and API connection",
      async () => {
        try {
          await renphoApi.getCurrentUser();
          return {
            content: [
              {
                type: "text" as const,
                text: `Renpho MCP Server Health Check\n\nStatus: Healthy\nTimestamp: ${new Date().toISOString()}\nAPI Connection: OK\nVersion: ${SERVER_VERSION}`,
              },
            ],
          };
        } catch (error) {
          const safeError = safeToolError(error, "health_check");
          logger.error("Renpho health check failed", {
            operation: "health_check",
            error: safeError.message,
          });
          return {
            content: [
              {
                type: "text" as const,
                text: `Renpho MCP Server Health Check\n\nStatus: Unhealthy\nTimestamp: ${new Date().toISOString()}\nAPI Connection: Failed\nVersion: ${SERVER_VERSION}`,
              },
            ],
          };
        }
      },
    );
  }

  return server;
}

export async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const server = createServer(config);
  const transport = new StdioServerTransport();

  process.on("SIGTERM", () => {
    logger.info("Received SIGTERM, shutting down");
    process.exit(0);
  });
  process.on("SIGINT", () => {
    logger.info("Received SIGINT, shutting down");
    process.exit(0);
  });

  await server.connect(transport);
  logger.info("Renpho MCP Server started");
}

const entryPoint = process.argv[1];
if (entryPoint && import.meta.url === pathToFileURL(entryPoint).href) {
  main().catch((error: unknown) => {
    const safeMessage =
      error instanceof RenphoApiError
        ? error.message
        : error instanceof Error && error.message.startsWith("RENPHO_")
          ? error.message
          : "Server startup failed";
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "error",
        message: "Failed to start Renpho MCP Server",
        error: safeMessage,
      }),
    );
    process.exit(1);
  });
}

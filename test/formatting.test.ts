import test from "node:test";
import assert from "node:assert/strict";
import type {
  RenphoMeasurement,
  RenphoSyncDiagnostics,
} from "../src/types/renpho.js";
import {
  formatMeasurement,
  formatMeasurementList,
  formatSyncDiagnostics,
} from "../src/utils/formatting.js";

const privateMeasurement: RenphoMeasurement = {
  id: "PRIVATE_MEASUREMENT_ID",
  time_stamp: 1_700_000_000,
  weight: 80,
  bodyfat: 20,
  user_id: "PRIVATE_BOUND_USER_ID",
  scale_user_id: "PRIVATE_SCALE_USER_ID",
};

test("normal measurement formatting omits internal user IDs", () => {
  const output = `${formatMeasurement(privateMeasurement)}\n${formatMeasurementList(
    [privateMeasurement],
  )}`;

  assert.doesNotMatch(output, /PRIVATE_BOUND_USER_ID/);
  assert.doesNotMatch(output, /PRIVATE_SCALE_USER_ID/);
  assert.doesNotMatch(output, /Bound User|Scale User/);
  assert.match(output, /80\.0 kg/);
});

test("sync diagnostics formatting exposes only aggregate status and timestamps", () => {
  const diagnostics: RenphoSyncDiagnostics = {
    user: {
      id: "PRIVATE_USER_ID",
      email: "PRIVATE_EMAIL@example.com",
      account_name: "PRIVATE_ACCOUNT_NAME",
    },
    family_members: [
      {
        id: "PRIVATE_FAMILY_ID",
        email: "PRIVATE_FAMILY_EMAIL@example.com",
        first_name: "PRIVATE_FAMILY_NAME",
      },
    ],
    scale_tables: [
      {
        table_name: "PRIVATE_TABLE_NAME",
        user_ids: ["PRIVATE_TABLE_USER_ID"],
        count: 12,
      },
    ],
    device_categories: [
      {
        category: "PRIVATE_CATEGORY_NAME",
        handled: false,
        has_data: true,
        detail: '{"secret":"PRIVATE_RAW_CATEGORY_DETAIL"}',
      },
    ],
    unhandled_device_categories_with_data: [
      {
        category: "PRIVATE_CATEGORY_NAME",
        handled: false,
        has_data: true,
        detail: "PRIVATE_RAW_CATEGORY_DETAIL",
      },
    ],
    measurement_devices: [
      {
        internal_model: "PRIVATE_DEVICE_MODEL",
        scale_name: "PRIVATE_DEVICE_NAME",
        mac: "PRIVATE_DEVICE_MAC",
        measurement_count: 2,
        latest_time_stamp: 1_700_000_100,
      },
    ],
    visible_latest_measurement: privateMeasurement,
    latest_associated_measurement: {
      ...privateMeasurement,
      id: "PRIVATE_OTHER_MEASUREMENT",
      weight: 999.9,
    },
    hidden_associated_measurements: [
      {
        ...privateMeasurement,
        id: "PRIVATE_HIDDEN_MEASUREMENT",
        weight: 888.8,
      },
    ],
    associated_measurement_count: 3,
    visible_measurement_count: 1,
    hidden_associated_measurement_count: 2,
    latest_measurement_age_hours: 4.5,
  };

  const output = formatSyncDiagnostics(diagnostics);

  for (const sentinel of [
    "PRIVATE_USER_ID",
    "PRIVATE_EMAIL",
    "PRIVATE_ACCOUNT_NAME",
    "PRIVATE_FAMILY_ID",
    "PRIVATE_FAMILY_NAME",
    "PRIVATE_TABLE_NAME",
    "PRIVATE_TABLE_USER_ID",
    "PRIVATE_CATEGORY_NAME",
    "PRIVATE_RAW_CATEGORY_DETAIL",
    "PRIVATE_DEVICE_MODEL",
    "PRIVATE_DEVICE_NAME",
    "PRIVATE_DEVICE_MAC",
    "999.9",
    "888.8",
  ]) {
    assert.doesNotMatch(output, new RegExp(sentinel));
  }
  assert.match(output, /Scale tables: 1/);
  assert.match(output, /Measurements inspected: 3/);
  assert.match(output, /Other or unselected measurements: 2/);
  assert.match(output, /Visible latest timestamp:/);
});

import test from "node:test";
import assert from "node:assert/strict";
import { RenphoApiService } from "../src/services/renpho-api.js";
import type { RenphoMeasurement } from "../src/types/renpho.js";

function createService() {
  return new RenphoApiService("test@example.com", "password");
}

function createSession() {
  return {
    token: "token",
    userId: "user-1",
    scaleUserIds: ["scale-1", "scale-2"],
    scaleTables: [
      { table_name: "table_a", user_ids: ["scale-1"], count: 120 },
      { table_name: "table_b", user_ids: ["scale-2"], count: 120 },
    ],
    user: {
      id: "user-1",
      email: "test@example.com",
    },
    expires_at: Date.now() + 60_000,
  };
}

function measurement(overrides: Partial<RenphoMeasurement>): RenphoMeasurement {
  return {
    id: "m-1",
    time_stamp: 1,
    weight: 80,
    ...overrides,
  };
}

test("getScaleUsers returns every discovered scale user across tables", async () => {
  const service = createService() as any;
  service.authenticate = async () => createSession();

  const scaleUsers = await service.getScaleUsers();

  assert.equal(scaleUsers.length, 2);
  assert.deepEqual(
    scaleUsers.map((entry: any) => ({
      user_id: entry.user_id,
      table_name: entry.table_name,
    })),
    [
      { user_id: "scale-1", table_name: "table_a" },
      { user_id: "scale-2", table_name: "table_b" },
    ],
  );
});

test("getMeasurements prefers measurements already bound to the logged in user", async () => {
  const service = createService() as any;
  const session = createSession();
  service.authenticate = async () => session;
  service.getAssociatedMeasurements = async () => [
    measurement({
      id: "hidden-newer",
      time_stamp: 200,
      scale_user_id: "scale-2",
      user_id: "other-user",
    }),
    measurement({
      id: "visible-current-user",
      time_stamp: 150,
      scale_user_id: "scale-1",
      user_id: "user-1",
    }),
  ];

  const measurements = await service.getMeasurements(undefined, undefined, 10);

  assert.equal(measurements.length, 1);
  assert.equal(measurements[0].id, "visible-current-user");
});

test("getMeasurements falls back to the only scale user when measurements are not yet bound", async () => {
  const service = createService() as any;
  const session = {
    ...createSession(),
    scaleUserIds: ["scale-1"],
    scaleTables: [{ table_name: "table_a", user_ids: ["scale-1"], count: 2 }],
  };
  service.authenticate = async () => session;
  service.getAssociatedMeasurements = async () => [
    measurement({
      id: "pending-bind",
      time_stamp: 300,
      scale_user_id: "scale-1",
    }),
  ];

  const measurements = await service.getMeasurements(undefined, undefined, 10);

  assert.equal(measurements.length, 1);
  assert.equal(measurements[0].id, "pending-bind");
});

test("getMeasurements fails closed when unbound measurements span multiple scale users", async () => {
  const service = createService() as any;
  const session = createSession();
  service.authenticate = async () => session;
  const ambiguousMeasurements = [
    measurement({ id: "other-a", time_stamp: 300, scale_user_id: "scale-1" }),
    measurement({ id: "other-b", time_stamp: 200, scale_user_id: "scale-2" }),
  ];
  service.getAssociatedMeasurements = async () => ambiguousMeasurements;

  assert.throws(
    () =>
      service.selectMeasurementsForCurrentUser(ambiguousMeasurements, session),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /multiple scale users.*none is bound/);
      assert.doesNotMatch(error.message, /scale-1|scale-2|other-a|other-b/);
      return true;
    },
  );
  await assert.rejects(
    () => service.getMeasurements(undefined, undefined, 10),
    /multiple scale users.*none is bound/,
  );
});

test("selectMeasurementsForCurrentUser returns no records when no scale users exist", () => {
  const service = createService() as any;
  const session = {
    ...createSession(),
    scaleUserIds: [],
  };

  assert.deepEqual(
    service.selectMeasurementsForCurrentUser(
      [measurement({ id: "unbound", scale_user_id: "unknown" })],
      session,
    ),
    [],
  );
});

test("fetchMeasurementPage preserves big integer ids as strings", async () => {
  const service = createService() as any;
  service.postEncryptedRaw = async () =>
    '[{"id":5919278420902642176,"timeStamp":1771059525,"bUserId":5245536005636456320,"subUserId":5245536005636456320,"weight":88.15}]';

  const page = await service.fetchMeasurementPage(
    createSession(),
    "table_a",
    ["scale-1"],
    1,
    50,
  );
  const mapped = service.mapMeasurement(page[0]);

  assert.equal(mapped.id, "5919278420902642176");
  assert.equal(mapped.user_id, "5245536005636456320");
  assert.equal(mapped.scale_user_id, "5245536005636456320");
});

test("fetchMeasurementsForTable pulls newest pages first when filtering recent timestamps", async () => {
  const service = createService() as any;
  const pagesVisited: number[] = [];
  service.fetchMeasurementPage = async (
    _session: unknown,
    _tableName: string,
    _userIds: string[],
    pageNum: number,
  ) => {
    pagesVisited.push(pageNum);

    if (pageNum === 3) {
      return [
        { id: 3, timeStamp: 300, weight: 80 },
        { id: 4, timeStamp: 250, weight: 79 },
      ];
    }

    if (pageNum === 2) {
      return [
        { id: 2, timeStamp: 150, weight: 78 },
        { id: 5, timeStamp: 120, weight: 77 },
      ];
    }

    return [{ id: 1, timeStamp: 90, weight: 76 }];
  };

  const results = await service.fetchMeasurementsForTable(
    createSession(),
    { table_name: "table_a", user_ids: ["scale-1"], count: 120 },
    ["scale-1"],
    2,
    200,
  );

  assert.deepEqual(pagesVisited, [3]);
  assert.deepEqual(
    results.map((entry: any) => entry.id),
    [3, 4],
  );
});

test("summarizeDeviceCategories reports every raw category with handled/data flags", async () => {
  const { summarizeDeviceCategories } =
    await import("../src/services/renpho-api.js");

  const categories = summarizeDeviceCategories({
    scale: [
      { userIds: [1], count: 387, tableName: "measurements_info_16" },
      { userIds: [2], count: 12, tableName: "measurements_info_19" },
    ],
    girth: 0,
    stepCount: 4,
    treadmill: { total: 0, hasMileageUnitSet: false },
    bodyScan: [{ userIds: [3], count: 9, tableName: "morpho_measurements_2" }],
  });

  const byName = new Map(
    categories.map((category) => [category.category, category]),
  );

  assert.equal(categories.length, 5);
  assert.deepEqual(
    {
      handled: byName.get("scale")?.handled,
      has_data: byName.get("scale")?.has_data,
    },
    { handled: true, has_data: true },
  );
  assert.ok(
    byName.get("scale")?.detail.includes("measurements_info_16 (387 records)"),
  );
  assert.deepEqual(
    {
      handled: byName.get("girth")?.handled,
      has_data: byName.get("girth")?.has_data,
    },
    { handled: false, has_data: false },
  );
  assert.equal(byName.get("stepCount")?.has_data, true);
  assert.equal(byName.get("treadmill")?.has_data, false);
  assert.deepEqual(
    {
      handled: byName.get("bodyScan")?.handled,
      has_data: byName.get("bodyScan")?.has_data,
    },
    { handled: false, has_data: true },
  );
  assert.ok(
    byName
      .get("bodyScan")
      ?.detail.includes("morpho_measurements_2 (9 records)"),
  );
});

test("aggregateMeasurementDevices groups by device identity with counts and latest timestamp", async () => {
  const { aggregateMeasurementDevices } =
    await import("../src/services/renpho-api.js");

  const devices = aggregateMeasurementDevices([
    measurement({
      id: "a",
      time_stamp: 100,
      internal_model: "ES-26M",
      scale_name: "Old Scale",
    }),
    measurement({
      id: "b",
      time_stamp: 300,
      internal_model: "ES-26M",
      scale_name: "Old Scale",
    }),
    measurement({
      id: "c",
      time_stamp: 200,
      internal_model: "MORPHO-1",
      scale_name: "MorphoScan",
    }),
  ]);

  assert.deepEqual(
    devices.map((device) => ({
      internal_model: device.internal_model,
      measurement_count: device.measurement_count,
      latest_time_stamp: device.latest_time_stamp,
    })),
    [
      {
        internal_model: "ES-26M",
        measurement_count: 2,
        latest_time_stamp: 300,
      },
      {
        internal_model: "MORPHO-1",
        measurement_count: 1,
        latest_time_stamp: 200,
      },
    ],
  );
});

test("getSyncDiagnostics surfaces device categories and measurement devices", async () => {
  const service = createService() as any;
  const session = {
    ...createSession(),
    deviceCategories: [
      { category: "scale", handled: true, has_data: true, detail: "2 entries" },
      {
        category: "bodyScan",
        handled: false,
        has_data: true,
        detail: "1 entries",
      },
      { category: "girth", handled: false, has_data: false, detail: "0" },
    ],
  };
  service.authenticate = async () => session;
  service.getFamilyMembers = async () => [];
  service.getAssociatedMeasurements = async () => [
    measurement({
      id: "a",
      time_stamp: 100,
      user_id: "user-1",
      scale_user_id: "scale-1",
      internal_model: "ES-26M",
    }),
  ];

  const diagnostics = await service.getSyncDiagnostics(7);

  assert.equal(diagnostics.device_categories.length, 3);
  assert.deepEqual(
    diagnostics.unhandled_device_categories_with_data.map(
      (category: any) => category.category,
    ),
    ["bodyScan"],
  );
  assert.deepEqual(
    diagnostics.measurement_devices.map((device: any) => device.internal_model),
    ["ES-26M"],
  );
});

test("getMeasurements fails with a diagnostics pointer when no scale tables exist", async () => {
  const service = createService() as any;
  service.authenticate = async () => ({
    ...createSession(),
    scaleTables: [],
    scaleUserIds: [],
  });

  await assert.rejects(
    () => service.getMeasurements(undefined, undefined, 10),
    /No scale devices found.*get_sync_diagnostics/,
  );
});

test("login sends the legacy-key app version and platform used by authenticated requests", async () => {
  const originalFetch = globalThis.fetch;
  const service = createService() as any;
  const requests: Array<{ url: string; init?: RequestInit }> = [];

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    let data: unknown;
    if (url === "https://cloud.renpho.com/renpho-aggregation/user/login") {
      data = { login: { id: 1, token: "token", email: "test@example.com" } };
    } else if (
      url === "https://cloud.renpho.com/renpho-aggregation/device/count"
    ) {
      data = { scale: [] };
    } else {
      throw new Error("Unexpected test request");
    }
    return new Response(
      JSON.stringify({
        code: 101,
        data: service.encryptAES(JSON.stringify(data)),
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    const user = await service.getCurrentUser();
    assert.equal(user.id, "1");
    assert.equal(requests.length, 2);
    const loginHeaders = new Headers(requests[0].init?.headers);
    const deviceHeaders = new Headers(requests[1].init?.headers);
    assert.equal(loginHeaders.get("content-type"), "application/json");
    assert.equal(loginHeaders.get("appVersion"), "7.0.0");
    assert.equal(loginHeaders.get("platform"), "android");
    assert.equal(
      loginHeaders.get("appVersion"),
      deviceHeaders.get("appVersion"),
    );
    assert.equal(loginHeaders.get("platform"), deviceHeaders.get("platform"));
    assert.equal(loginHeaders.has("token"), false);
    assert.equal(loginHeaders.has("userId"), false);
    const loginBody = JSON.parse(String(requests[0].init?.body));
    const payload = JSON.parse(service.decryptAES(loginBody.encryptData));
    assert.equal(payload.login.appRevision, loginHeaders.get("appVersion"));
    assert.equal(payload.login.platform, loginHeaders.get("platform"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("login decryption errors expose only the status and code without retrying", async () => {
  const originalFetch = globalThis.fetch;
  const responseSentinel = "PRIVATE_LOGIN_RESPONSE_SENTINEL";
  const service = createService();
  let requests = 0;

  globalThis.fetch = (async () => {
    requests += 1;
    return new Response(JSON.stringify({ code: -114, msg: responseSentinel }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(() => service.getCurrentUser(), {
      name: "RenphoApiError",
      message:
        "Renpho request failed for renpho-aggregation/user/login: HTTP 200, code=-114",
    });
    assert.equal(requests, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Renpho requests abort and return a sanitized error on timeout", async () => {
  const originalFetch = globalThis.fetch;
  let requestSignal: AbortSignal | undefined;
  const service = new RenphoApiService("test@example.com", "password", {
    requestTimeoutMs: 10,
    maxResponseBytes: 1024,
  });

  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    requestSignal = init?.signal ?? undefined;
    return await new Promise<Response>((_resolve, reject) => {
      requestSignal?.addEventListener("abort", () => {
        reject(new Error("LOW_LEVEL_TIMEOUT_SENTINEL"));
      });
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => service.getCurrentUser(),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(
          error.message,
          /renpho-aggregation\/user\/login.*timed out/,
        );
        assert.doesNotMatch(error.message, /LOW_LEVEL_TIMEOUT_SENTINEL/);
        return true;
      },
    );
    assert.equal(requestSignal?.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Renpho requests enforce the streamed response size and abort", async () => {
  const originalFetch = globalThis.fetch;
  let requestSignal: AbortSignal | undefined;
  const encoder = new TextEncoder();
  const chunks = [
    encoder.encode('{"code":500,"msg":"'),
    encoder.encode('OVERSIZED_RESPONSE_SENTINEL"}'),
  ];
  const service = new RenphoApiService("test@example.com", "password", {
    requestTimeoutMs: 1000,
    maxResponseBytes: chunks[0].byteLength,
  }) as any;

  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    requestSignal = init?.signal ?? undefined;
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        service.postEncryptedRaw("RenphoHealth/test", createSession(), null),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /RenphoHealth\/test.*size limit/);
        assert.doesNotMatch(error.message, /OVERSIZED_RESPONSE_SENTINEL/);
        return true;
      },
    );
    assert.equal(requestSignal?.aborted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Renpho API errors expose status and numeric code but redact response content", async () => {
  const originalFetch = globalThis.fetch;
  const responseSentinel = "PRIVATE_RESPONSE_MESSAGE_SENTINEL";
  const bodySentinel = "PRIVATE_RESPONSE_BODY_SENTINEL";
  const service = createService() as any;

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        code: 40301,
        msg: responseSentinel,
        debugBody: bodySentinel,
      }),
      { status: 403, headers: { "content-type": "application/json" } },
    )) as typeof fetch;

  try {
    await assert.rejects(
      () =>
        service.postEncryptedRaw("RenphoHealth/test", createSession(), null),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /RenphoHealth\/test/);
        assert.match(error.message, /HTTP 403/);
        assert.match(error.message, /code=40301/);
        assert.doesNotMatch(error.message, new RegExp(responseSentinel));
        assert.doesNotMatch(error.message, new RegExp(bodySentinel));
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

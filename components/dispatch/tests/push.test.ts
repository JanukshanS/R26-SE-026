/**
 * Job-offer push notifications. Mocked database and network only: no test
 * here touches a real database or Expo's servers.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    providerPushToken: { findMany: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock("../src/utils/prisma", () => ({ prisma: mockPrisma }));

import { isExpoPushToken, notifyProvider, serviceLabel } from "../src/services/push";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const reply = (tickets: unknown[]) => ({ ok: true, status: 200, json: async () => ({ data: tickets }) });
const message = { title: "New roadside job", body: "Flat tire change · 2.1 km away.", data: { type: "job_offer", incidentId: "inc-1" }, ttl: 120 };

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.providerPushToken.deleteMany.mockResolvedValue({ count: 0 });
});

describe("notifyProvider", () => {
  it("sends a high-priority push on the job channel to every phone the provider registered", async () => {
    mockPrisma.providerPushToken.findMany.mockResolvedValue([{ token: "ExponentPushToken[aaaaaaaaaa]" }, { token: "ExponentPushToken[bbbbbbbbbb]" }]);
    fetchMock.mockResolvedValue(reply([{ status: "ok" }, { status: "ok" }]));

    expect(await notifyProvider("prov-1", message)).toBe(2);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://exp.host/--/api/v2/push/send");
    const sent = JSON.parse(init.body);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      to: "ExponentPushToken[aaaaaaaaaa]",
      title: "New roadside job",
      priority: "high",
      sound: "default",
      channelId: "job-offers",
      ttl: 120,
      data: { type: "job_offer", incidentId: "inc-1" },
    });
  });

  it("forgets phones that uninstalled the app", async () => {
    mockPrisma.providerPushToken.findMany.mockResolvedValue([{ token: "ExponentPushToken[alive00000]" }, { token: "ExponentPushToken[gone000000]" }]);
    fetchMock.mockResolvedValue(reply([{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }]));

    expect(await notifyProvider("prov-1", message)).toBe(1);
    expect(mockPrisma.providerPushToken.deleteMany).toHaveBeenCalledWith({ where: { token: { in: ["ExponentPushToken[gone000000]"] } } });
  });

  it("does nothing for a provider with no phone registered", async () => {
    mockPrisma.providerPushToken.findMany.mockResolvedValue([]);
    expect(await notifyProvider("prov-1", message)).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never throws: a network failure or an Expo error is logged and dispatch carries on", async () => {
    mockPrisma.providerPushToken.findMany.mockResolvedValue([{ token: "ExponentPushToken[aaaaaaaaaa]" }]);
    fetchMock.mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(notifyProvider("prov-1", message)).resolves.toBe(0);

    fetchMock.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
    await expect(notifyProvider("prov-1", message)).resolves.toBe(0);

    mockPrisma.providerPushToken.findMany.mockRejectedValueOnce(new Error("db down"));
    await expect(notifyProvider("prov-1", message)).resolves.toBe(0);
  });
});

describe("helpers", () => {
  it("accepts only Expo push tokens", () => {
    expect(isExpoPushToken("ExponentPushToken[xYz123AbC456]")).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[xYz123AbC456]")).toBe(true);
    expect(isExpoPushToken("fcm-raw-token")).toBe(false);
    expect(isExpoPushToken("ExponentPushToken[]")).toBe(false);
  });

  it("turns a service type into words", () => {
    expect(serviceLabel("FLAT_TIRE_CHANGE")).toBe("Flat tire change");
    expect(serviceLabel("LOCKOUT")).toBe("Lockout");
  });
});

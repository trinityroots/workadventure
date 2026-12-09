import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/front/Enum/EnvironmentVariable", () => ({ CORE_URL: "https://core.test" }));

import {
    answerGuestRequest,
    banUser,
    createGuestInviteLink,
    fetchGuestStatus,
    guestInboxStore,
    gateStageFor,
    loginPlayUri,
    refreshGuestInbox,
} from "../../../src/front/Services/guestApproval";

function respond(status: number, body: unknown = {}) {
    return vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
}

describe("loginPlayUri", () => {
    it("keeps the guest invite token that the room key drops", () => {
        const key = "https://play.test/~/trinityroots/office.wam";
        expect(loginPlayUri(key, new URLSearchParams("guestInvite=abc&alone=1"))).toBe(`${key}?guestInvite=abc`);
    });

    it("leaves the room key alone without an invite", () => {
        const key = "https://play.test/~/trinityroots/office.wam";
        expect(loginPlayUri(key, new URLSearchParams("alone=1"))).toBe(key);
    });
});

describe("gateStageFor", () => {
    it("keeps waiting while pending, shows joining once approved, and ends on declined or expired", () => {
        expect(gateStageFor("pending")).toBe("waiting");
        expect(gateStageFor("approved")).toBe("joining");
        expect(gateStageFor("declined")).toBe("declined");
        expect(gateStageFor("expired")).toBe("expired");
    });
});

describe("guest approval requests", () => {
    beforeEach(() => {
        const storage = new Map<string, string>([["authToken", "my-token"]]);
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value),
        });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        guestInboxStore.set([]);
    });

    it("creates an invite link carrying the token in the room URL", async () => {
        const fetchMock = respond(200, { token: "tok1", expiresAt: 1 });
        vi.stubGlobal("fetch", fetchMock);
        const expiresAt = "2026-12-20T16:59:59.999Z";
        const link = await createGuestInviteLink("https://play.test/_/global/map.json?x=1#Lounge", expiresAt);
        expect(link).toBe("https://play.test/_/global/map.json?x=1&guestInvite=tok1#Lounge");
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://core.test/api/guest/invites");
        expect(JSON.parse(init.body)).toEqual({ expiresAt });
        expect(new Headers(init.headers).get("Authorization")).toBe("Bearer my-token");
    });

    it("bans a user by id with an optional reason, and reports whether it worked", async () => {
        const fetchMock = respond(204);
        vi.stubGlobal("fetch", fetchMock);
        expect(await banUser("a+b@gmail.com", "spamming")).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://core.test/api/users/a%2Bb%40gmail.com/ban");
        expect(init.method).toBe("POST");
        expect(JSON.parse(init.body)).toEqual({ reason: "spamming" });
        expect(new Headers(init.headers).get("Authorization")).toBe("Bearer my-token");
        vi.stubGlobal("fetch", respond(403));
        expect(await banUser("b@gmail.com")).toBe(false);
    });

    it("reads the request status of the waiting guest", async () => {
        vi.stubGlobal("fetch", respond(200, { status: "approved" }));
        expect(await fetchGuestStatus()).toBe("approved");
        vi.stubGlobal("fetch", respond(404));
        await expect(fetchGuestStatus()).rejects.toThrow();
    });

    it("loads the inbox into the store, and treats 404/403 as 'no guest feature'", async () => {
        vi.stubGlobal(
            "fetch",
            respond(200, { requests: [{ id: "r1", guestName: "Anna", guestEmail: "a@gmail.com", expiresAt: 1 }] }),
        );
        expect(await refreshGuestInbox()).toBe(true);
        expect(get(guestInboxStore).map((r) => r.id)).toEqual(["r1"]);

        vi.stubGlobal("fetch", respond(404));
        expect(await refreshGuestInbox()).toBe(false);
        expect(get(guestInboxStore)).toEqual([]);
    });

    it("answers a request and removes it from the inbox", async () => {
        guestInboxStore.set([{ id: "r1", guestName: "Anna", guestEmail: "a@gmail.com", expiresAt: 1 }]);
        const fetchMock = respond(200);
        vi.stubGlobal("fetch", fetchMock);
        expect(await answerGuestRequest("r1", true)).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://core.test/api/guest/inbox/r1/answer");
        expect(JSON.parse(init.body)).toEqual({ approve: true });
        expect(get(guestInboxStore)).toEqual([]);
    });
});

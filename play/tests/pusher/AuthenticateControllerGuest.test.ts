// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Application, Request, Response } from "express";

vi.mock("../../src/pusher/enums/EnvironmentVariable", async () => {
    const base = await import("./mocks/pusherEnvironmentVariableMock");
    return { ...base, OPENID_ALLOWED_EMAIL_DOMAINS: ["trinityroots.co.th", "roots.tech"] };
});

const { getUserInfo } = vi.hoisted(() => ({ getUserInfo: vi.fn() }));
vi.mock("../../src/pusher/services/OpenIDClient", () => ({ openIDClient: { getUserInfo } }));

const { guestEntry } = vi.hoisted(() => ({ guestEntry: vi.fn() }));
vi.mock("../../src/pusher/services/AdminApi", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown> & { adminApi: Record<string, unknown> }>();
    actual.adminApi.guestEntry = guestEntry;
    return actual;
});

const { AuthenticateController } = await import("../../src/pusher/controllers/AuthenticateController");
const { jwtTokenManager } = await import("../../src/pusher/services/JWTTokenManager");

type Handler = (req: Request, res: Response) => Promise<void> | void;

function buildRoutes(): Map<string, Handler> {
    const routes = new Map<string, Handler>();
    const app = {
        get: (path: string, handler: never) => routes.set(path, handler),
        post: vi.fn(),
        options: vi.fn(),
    };
    new AuthenticateController(app as unknown as Application);
    return routes;
}

function fakeResponse() {
    return {
        status: vi.fn().mockReturnThis(),
        send: vi.fn(),
        type: vi.fn().mockReturnThis(),
        redirect: vi.fn(),
        clearCookie: vi.fn(),
    };
}

describe("/openid-callback with external guests", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    async function callCallback(email: string, playUri = "http://play.test/_/global/map.json") {
        getUserInfo.mockResolvedValue({ email, access_token: "google-access", username: "Someone" });
        const res = fakeResponse();
        const req = { cookies: { playUri }, method: "GET", originalUrl: "/" };
        await buildRoutes().get("/openid-callback")!(req as unknown as Request, res as unknown as Response);
        return res;
    }

    function tokenFrom(res: { send: ReturnType<typeof vi.fn> }): string {
        const html = String(res.send.mock.calls[0][0]);
        return /setItem\("authToken", "([^"]+)"\)/.exec(html)![1];
    }

    it("lets company staff straight in with a normal session, without asking core about guests", async () => {
        const res = await callCallback("mali@trinityroots.co.th");
        const data = await jwtTokenManager.verifyJWTToken(tokenFrom(res));
        expect(data.identifier).toBe("mali@trinityroots.co.th");
        expect(data.guest).toBeUndefined();
        expect(guestEntry).not.toHaveBeenCalled();
    });

    it("gives an invited outside email a pending guest pass without any Google access token", async () => {
        guestEntry.mockResolvedValue("pending");
        const res = await callCallback("anna@gmail.com");
        const token = tokenFrom(res);
        await expect(jwtTokenManager.verifyJWTToken(token)).rejects.toThrow();
        const data = await jwtTokenManager.verifyJWTToken(token, false, true);
        expect(data.guest).toBe("pending");
        expect(data.identifier).toBe("anna@gmail.com");
        expect(data.accessToken).toBeUndefined();
    });

    it("also gives the pending pass to a guest core already lets in (CMS invite)", async () => {
        guestEntry.mockResolvedValue("allowed");
        const res = await callCallback("anna@gmail.com");
        expect((await jwtTokenManager.verifyJWTToken(tokenFrom(res), false, true)).guest).toBe("pending");
    });

    it("passes the guest's name and the invite token from the link to core", async () => {
        guestEntry.mockResolvedValue("pending");
        await callCallback("anna@gmail.com", "http://play.test/_/global/map.json?guestInvite=tok123&x=1#Lounge");
        expect(guestEntry).toHaveBeenCalledWith("anna@gmail.com", "Someone", "tok123");
    });

    it("asks core without a token when the link has none", async () => {
        guestEntry.mockResolvedValue("allowed");
        await callCallback("anna@gmail.com");
        expect(guestEntry).toHaveBeenCalledWith("anna@gmail.com", "Someone", undefined);
    });

    it("redirects an uninvited outside email to the invalid page and issues no token", async () => {
        guestEntry.mockResolvedValue("invalid");
        const res = await callCallback("stranger@gmail.com");
        expect(res.redirect).toHaveBeenCalledWith("http://pusher.test/guest-invalid");
        expect(res.send).not.toHaveBeenCalled();
    });
});

describe("/guest-invalid", () => {
    it("explains that the email is not invited", async () => {
        const res = fakeResponse();
        await buildRoutes().get("/guest-invalid")!({} as Request, res as unknown as Response);
        expect(res.status).toHaveBeenCalledWith(403);
        expect(String(res.send.mock.calls[0][0])).toMatch(/not invited/i);
    });
});

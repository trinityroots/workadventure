import fs from "fs";
import { v4 } from "uuid";
import type { MeResponse } from "@workadventure/messages";
import { MeRequest } from "@workadventure/messages";
import { z } from "zod";
import { errors } from "jose";
import Mustache from "mustache";
import type { Application } from "express";
import Debug from "debug";
import type { AuthTokenData } from "../services/JWTTokenManager";
import { jwtTokenManager } from "../services/JWTTokenManager";
import { openIDClient } from "../services/OpenIDClient";
import { adminApi } from "../services/AdminApi";
import { DISABLE_ANONYMOUS, FRONT_URL, MATRIX_PUBLIC_URI, PUSHER_URL } from "../enums/EnvironmentVariable";
import { adminService } from "../services/AdminService";
import { validateQuery } from "../services/QueryValidator";
import { VerifyDomainService } from "../services/verifyDomain/VerifyDomainService";
import { matrixProvider } from "../services/MatrixProvider";
import { getClientIpFromXForwardedFor } from "../services/ClientIp";
import { BaseHttpController } from "./BaseHttpController";

const debug = Debug("pusher:requests");

/** Query parameter that carries a guest invite token in the room link a team member shares. */
const GUEST_INVITE_PARAM = "guestInvite";

export class AuthenticateController extends BaseHttpController {
    private readonly redirectToMatrixFile: string;
    private readonly redirectToPlayFile: string;
    private readonly redirectToRoomFile: string;
    constructor(app: Application) {
        super(app);

        let redirectToMatrixPath: string;
        if (fs.existsSync("dist/public/redirectToMatrix.html")) {
            // In prod mode
            redirectToMatrixPath = "dist/public/redirectToMatrix.html";
        } else if (fs.existsSync("redirectToMatrix.html")) {
            // In dev mode
            redirectToMatrixPath = "redirectToMatrix.html";
        } else {
            throw new Error("Could not find redirectToMatrix.html file");
        }

        this.redirectToMatrixFile = fs.readFileSync(redirectToMatrixPath, "utf8");

        // Pre-parse the file for speed (and validation)
        Mustache.parse(this.redirectToMatrixFile);

        let redirectToPlayPath: string;
        if (fs.existsSync("dist/public/redirectToPlay.html")) {
            // In prod mode
            redirectToPlayPath = "dist/public/redirectToPlay.html";
        } else if (fs.existsSync("redirectToPlay.html")) {
            // In dev mode
            redirectToPlayPath = "redirectToPlay.html";
        } else {
            throw new Error("Could not find redirectToPlay.html file");
        }

        this.redirectToPlayFile = fs.readFileSync(redirectToPlayPath, "utf8");

        // Pre-parse the file for speed (and validation)
        Mustache.parse(this.redirectToPlayFile);

        let redirectToRoomPath: string;
        if (fs.existsSync("dist/public/redirectToRoom.html")) {
            redirectToRoomPath = "dist/public/redirectToRoom.html";
        } else if (fs.existsSync("redirectToRoom.html")) {
            redirectToRoomPath = "redirectToRoom.html";
        } else {
            throw new Error("Could not find redirectToRoom.html file");
        }

        this.redirectToRoomFile = fs.readFileSync(redirectToRoomPath, "utf8");

        // Pre-parse the file for speed (and validation)
        Mustache.parse(this.redirectToRoomFile);
    }

    routes(): void {
        this.openIDLogin();
        this.me();
        this.openIDCallback();
        this.guestInvalid();
        this.matrixCallback();
        this.logoutCallback();
        this.anonymLogin();
        this.profileCallback();
        this.logoutUser();
    }

    private openIDLogin(): void {
        /**
         * @openapi
         * /login-screen:
         *   get:
         *     description: Redirects the user to the OpenID login screen
         *     parameters:
         *      - name: "nonce"
         *        in: "query"
         *        description: "todo"
         *        required: true
         *        type: "string"
         *      - name: "state"
         *        in: "query"
         *        description: "todo"
         *        required: true
         *        type: "string"
         *      - name: "playUri"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *     responses:
         *       302:
         *         description: Redirects the user to the OpenID login screen
         *
         */

        this.app.get("/login-screen", async (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            const query = validateQuery(
                req,
                res,
                z.object({
                    playUri: z.string(),
                    manuallyTriggered: z.literal("true").optional(),
                    chatRoomId: z.string().optional(),
                    providerId: z.string().optional(),
                    providerScopes: z.string().array().optional(), // Optional scopes to request
                }),
            );
            if (query === undefined) {
                return;
            }

            // Let's validate the playUri (we don't want a hacker to forge a URL that will redirect to a malicious URL)
            const verifyDomainService_ = VerifyDomainService.get(await adminService.getCapabilities());
            const verifyDomainResult = await verifyDomainService_.verifyDomain(query.playUri);
            if (!verifyDomainResult) {
                res.status(403);
                res.send("Unauthorized domain in playUri");
                return;
            }

            const loginUri = await openIDClient.authorizationUrl(
                res,
                query.playUri,
                req,
                query.manuallyTriggered,
                query.chatRoomId,
                query.providerId,
                query.providerScopes,
            );
            res.cookie("playUri", query.playUri, {
                httpOnly: true, // dont let browser javascript access cookie ever
                secure: req.secure, // only use cookie over https
            });

            res.redirect(loginUri);
            return;
        });
    }

    private me(): void {
        /**
         * @openapi
         * /me:
         *   get:
         *     description: TODO
         *     parameters:
         *      - name: "code"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *      - name: "nonce"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *      - name: "token"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *      - name: "playUri"
         *        in: "query"
         *        description: "todo"
         *        required: true
         *        type: "string"
         *     responses:
         *       200:
         *         description: Response to the /me endpoint
         *         schema:
         *           $ref: '#/definitions/MeResponse'
         *       401:
         *         description: Thrown when the token is invalid
         */

        this.app.get("/me", async (req, res) => {
            const IPAddress = getClientIpFromXForwardedFor(req.header("x-forwarded-for"));
            debug(
                `AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${IPAddress} — Time: ${Date.now()}`,
            );
            // Express 5 re-parses req.query on every access, and the session JWT
            // must never travel in a URL — the Authorization header is the only
            // accepted carrier.
            const query = validateQuery(req, res, MeRequest.omit({ token: true }));
            if (query === undefined) {
                return;
            }
            const authHeader = req.header("authorization") ?? "";
            const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
            if (!token) {
                res.status(401).json(["Missing Authorization header"]);
                return;
            }
            const { playUri, localStorageCompanionTextureId, chatID } = query;
            let localStorageCharacterTextureIds = query["localStorageCharacterTextureIds[]"];
            if (typeof localStorageCharacterTextureIds === "string") {
                localStorageCharacterTextureIds = [localStorageCharacterTextureIds];
            }
            try {
                const authTokenData: AuthTokenData = await jwtTokenManager.verifyJWTToken(token, false);

                // Check the OpenID access token (renewing it if expired) before calling the admin, which uses it to
                // identify the member
                const checkResult =
                    authTokenData.accessToken === undefined
                        ? undefined
                        : await openIDClient
                              .checkTokenAuthWithRefresh(authTokenData.accessToken, authTokenData.encryptedRefreshToken)
                              .catch((err) => {
                                  console.warn("Error while checking token auth", err);
                                  throw new errors.JWTInvalid("Invalid token");
                              });
                // A renewal stands for a new login: use the current claims so that removed tags are not carried over
                const { username, locale, tags } = checkResult?.refreshed ? checkResult.claims : authTokenData;

                //Get user data from Admin Back Office
                //This is very important to create User Local in LocalStorage in WorkAdventure
                const resUserData = await adminService.fetchMemberDataByUuid(
                    authTokenData.identifier,
                    checkResult?.accessToken,
                    playUri,
                    IPAddress,
                    localStorageCharacterTextureIds ?? [],
                    localStorageCompanionTextureId,
                    req.header("accept-language"),
                    tags,
                    chatID,
                );

                if (resUserData.status === "error") {
                    res.json(resUserData);
                    return;
                }

                if (checkResult === undefined) {
                    //if not nonce and code, anonymous user connected
                    //get data with identifier and return token
                    res.json({
                        authToken: token,
                        username,
                        locale,
                        // TODO: replace ... with each property
                        ...resUserData,
                        matrixUserId: authTokenData?.matrixUserId,
                        matrixServerUrl: MATRIX_PUBLIC_URI,
                    } satisfies MeResponse);
                    return;
                }

                const authToken = checkResult.refreshed
                    ? await jwtTokenManager.createAuthToken(
                          authTokenData.identifier,
                          checkResult.accessToken,
                          username,
                          locale,
                          tags,
                          authTokenData.matrixUserId,
                          checkResult.encryptedRefreshToken,
                      )
                    : token;

                res.json({
                    username,
                    authToken,
                    locale,
                    matrixUserId: authTokenData?.matrixUserId,
                    matrixServerUrl: (checkResult.userInfo.matrix_url as string | undefined) ?? MATRIX_PUBLIC_URI,
                    // TODO: replace ... with each property
                    ...resUserData,
                    ...checkResult.userInfo,
                } satisfies MeResponse);
                return;
            } catch (err) {
                if (err instanceof errors.JWTInvalid || err instanceof errors.JWTExpired) {
                    res.status(401);
                    res.send("Invalid token");
                    return;
                }

                /*if (isAxiosError(err)) {
                    const errorType = ErrorApiData.safeParse(err?.response?.data);
                    if (errorType.success) {
                        const status = err?.response?.status ?? 500;
                        res.atomic(() => {
                            res.sendStatus(status);
                            res.json(errorType.data);
                        });
                        return;
                    }
                }*/
                throw err;
            }
        });
    }

    private openIDCallback(): void {
        /**
         * @openapi
         * /openid-callback:
         *   get:
         *     description: This endpoint is meant to be called by the OpenID provider after the OpenID provider handles a login attempt. The OpenID provider redirects the browser to this endpoint.
         *     parameters:
         *      - name: "code"
         *        in: "query"
         *        description: "A unique code to be exchanged for an authentication token"
         *        required: false
         *        type: "string"
         *      - name: "nonce"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *     responses:
         *       302:
         *         description: Redirects to play once authentication is done, unless we use an AdminAPI (in this case, we redirect to the AdminAPI with same parameters)
         */

        this.app.get("/openid-callback", async (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            const playUri = req.cookies.playUri;
            if (!playUri) {
                throw new Error("Missing playUri in cookies");
            }

            let userInfo = null;
            try {
                userInfo = await openIDClient.getUserInfo(req, res, playUri);
            } catch (err) {
                //if no access on openid provider, return error
                console.error("An error occurred while connecting to OpenID Provider => ", err);
                res.status(500);
                res.send("An error occurred while connecting to OpenID Provider");
                return;
            }
            const email = userInfo.email || userInfo.sub;
            if (!email) {
                throw new Error("No email in the response");
            }
            // Core decides who may sign in: staff, an invited guest, or no one (not invited, or banned). A guest
            // not yet approved still gets a session; core's room access holds them at the waiting screen.
            const entry = await adminApi.guestEntry(
                email,
                userInfo?.username,
                new URL(playUri).searchParams.get(GUEST_INVITE_PARAM) ?? undefined,
            );
            if (entry === "invalid") {
                console.warn(`Login refused: ${email} is not an invited guest`);
                res.clearCookie("playUri");
                res.redirect(`${PUSHER_URL}/guest-invalid`);
                return;
            }
            const authToken = await jwtTokenManager.createAuthToken(
                email,
                userInfo?.access_token,
                userInfo?.username,
                userInfo?.locale,
                userInfo?.tags,
                email ? matrixProvider.getBareMatrixIdFromEmail(email) : undefined,
                userInfo?.encrypted_refresh_token,
            );

            const matrixPublicUri = userInfo.matrix_url ?? MATRIX_PUBLIC_URI;

            // If Matrix is configured, we need to get an access token for the Synapse server
            if (matrixPublicUri) {
                // TODO: check Matrix server login parameters to be sure we can connect

                const matrixCallbackUrl = new URL("/matrix-callback", PUSHER_URL).toString();
                let redirectPath = "/_matrix/client/v3/login/sso/redirect";
                if (userInfo.matrix_identity_provider) {
                    redirectPath += "/" + userInfo.matrix_identity_provider;
                }
                const matrixRedirectUrl = new URL(redirectPath, matrixPublicUri);
                matrixRedirectUrl.searchParams.append("redirectUrl", matrixCallbackUrl);

                // Note: the authToken cannot be saved in a cookie because sometimes, it can be pretty large (>4kB)
                // Therefore, we use localStorage to store it. So we need to render an HTML page with a script that will
                // save the token in localStorage
                const html = Mustache.render(this.redirectToMatrixFile, {
                    authToken,
                    matrixRedirectUrl: matrixRedirectUrl.toString(),
                });

                res.type("html").send(html);

                return;
            }

            res.clearCookie("playUri");
            // The session JWT goes through localStorage — a query string would
            // put it in browser history and server logs.
            const html = Mustache.render(this.redirectToRoomFile, {
                authToken,
                playUri,
            });
            res.type("html").send(html);
            return;
        });
    }

    /** Where an email that was not invited as a guest lands after signing in. */
    private guestInvalid(): void {
        this.app.get("/guest-invalid", (req, res) => {
            res.status(403)
                .type("html")
                .send(
                    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not invited</title>' +
                        '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
                        '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
                        'background:#1b1b29;color:#fff;font-family:system-ui,sans-serif;padding:1rem;box-sizing:border-box">' +
                        '<main style="width:440px;max-width:100%;box-sizing:border-box;padding:2rem;text-align:center;' +
                        "background:rgba(27,27,41,.95);border:1px solid rgba(255,255,255,.15);border-radius:6px;" +
                        'box-shadow:0 18px 50px rgba(0,0,0,.55)">' +
                        '<h1 style="margin:0 0 1rem;font:700 1.125rem ui-monospace,monospace;letter-spacing:.05em;' +
                        'text-transform:uppercase;color:#ff475a">You are not invited</h1>' +
                        '<p style="margin:0;font-size:.875rem;line-height:1.5;color:rgba(255,255,255,.8)">' +
                        "This email is not invited to this world. Ask a Trinityroots team member for an invite link, " +
                        "then open it and sign in with the Google account they invited.</p></main></body></html>",
                );
        });
    }

    private matrixCallback(): void {
        /**
         * @openapi
         * /matrix-callback:
         *   get:
         *     description: This endpoint is meant to be called by the Matrix server (Synapse) after the OpenID provider connected to Synapse handles a login attempt. Synapse redirects the browser to this endpoint.
         *     parameters:
         *      - name: "loginToken"
         *        in: "query"
         *        description: "A unique token that can be exchanged for a Matrix authentication token"
         *        required: true
         *        type: "string"
         *     responses:
         *       302:
         *         description: Redirects to play once authentication is done.
         */
        this.app.get("/matrix-callback", (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            const playUri = req.cookies.playUri;
            if (!playUri) {
                throw new Error("Missing playUri in cookies");
            }

            const query = validateQuery(
                req,
                res,
                z.object({ loginToken: z.string(), chatRoomId: z.string().optional() }),
            );
            if (query === undefined) {
                return;
            }

            res.clearCookie("playUri");
            res.clearCookie("authToken");
            const playUriUrl = new URL(req.cookies.playUri);
            playUriUrl.searchParams.append("matrixLoginToken", query.loginToken);

            if (query.chatRoomId) {
                playUriUrl.searchParams.append("chatRoomId", query.chatRoomId);
            }

            const html = Mustache.render(this.redirectToPlayFile, {
                playUri: playUriUrl.toString(),
            });
            res.type("html").send(html);
            return;
        });
    }

    /**
     * @openapi
     * /anonymLogin:
     *   post:
     *     description: Generates an "anonymous" JWT token allowing to connect to WorkAdventure anonymously.
     *     responses:
     *       200:
     *         description: The details of the logged user
     *         content:
     *           application/json:
     *             schema:
     *               type: object
     *               properties:
     *                 authToken:
     *                   type: string
     *                   description: A unique identification JWT token
     *                 userUuid:
     *                   type: string
     *                   description: Unique user ID
     *       403:
     *         description: Anonymous login is disabled at the configuration level (environment variable DISABLE_ANONYMOUS = true)
     */
    private anonymLogin(): void {
        this.app.post("/anonymLogin", async (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            // We refuse the anonymous login if the anonymous mode is disabled AND that the default woka name is not set
            if (DISABLE_ANONYMOUS) {
                res.status(403).send("");
                return;
            } else {
                const userUuid = v4();
                const authToken = await jwtTokenManager.createAuthToken(userUuid);
                res.json({
                    authToken,
                    userUuid,
                });
                return;
            }
        });
    }

    /**
     * @openapi
     * /profile-callback:
     *   get:
     *     description: ???
     *     parameters:
     *      - name: "token"
     *        in: "query"
     *        description: "A JWT authentication token ???"
     *        required: true
     *        type: "string"
     *      - name: "playUri"
     *        in: "query"
     *        description: "Room URL of the current virtual place"
     *        required: true
     *        type: "string"
     *     responses:
     *       302:
     *         description: Redirects the user to the profile screen of the admin
     */
    private profileCallback(): void {
        this.app.get("/profile-callback", async (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            const query = validateQuery(
                req,
                res,
                z.object({
                    playUri: z.string(),
                }),
            );
            if (query === undefined) {
                return;
            }
            const { playUri } = query;
            const authHeader = req.header("authorization") ?? "";
            const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
            if (!token) {
                res.status(401).json(["Missing Authorization header"]);
                return;
            }
            const authTokenData: AuthTokenData = await jwtTokenManager.verifyJWTToken(token, false);
            if (authTokenData.accessToken == undefined) {
                throw Error("Token cannot be checked on OpenID connect provider");
            }
            await openIDClient.checkTokenAuth(authTokenData.accessToken);

            const accessToken = authTokenData.accessToken;
            // The client fetches this URL with the session JWT in a header and
            // points its profile iframe at the returned address.
            res.json({ url: adminService.getProfileUrl(accessToken, playUri) });
            return;
        });
    }

    private logoutCallback(): void {
        /**
         * @openapi
         * /logout-callback:
         *   get:
         *     description: TODO
         *     parameters:
         *      - name: "token"
         *        in: "query"
         *        description: "todo"
         *        required: false
         *        type: "string"
         *     responses:
         *       200:
         *         description: TODO
         *
         */
        this.app.get("/logout-callback", (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            // if no playUri, redirect to front
            if (!req.cookies.playUri) {
                res.redirect(FRONT_URL);
                return;
            }

            // when user logout, redirect to playUri saved in cookie
            const logOutAdminUrl = new URL(req.cookies.playUri);
            res.clearCookie("playUri");
            res.redirect(logOutAdminUrl.toString());
            return;
        });
    }

    private logoutUser(): void {
        /**
         * @openapi
         * /logout:
         *   get:
         *     description: TODO
         *     responses:
         *       302:
         *         description: Redirects the user to the OpenID logout screen
         */
        this.app.get("/logout", async (req, res) => {
            debug(`AuthenticateController => [${req.method}] ${req.originalUrl} — IP: ${req.ip} — Time: ${Date.now()}`);
            const query = validateQuery(
                req,
                res,
                z.object({
                    playUri: z.string(),
                    redirect: z.string().optional(),
                }),
            );
            if (query === undefined) {
                return;
            }

            const authHeader = req.header("authorization") ?? "";
            const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
            if (!token) {
                res.status(401).json(["Missing Authorization header"]);
                return;
            }

            const verifyDomainService_ = VerifyDomainService.get(await adminService.getCapabilities());
            const verifyDomainResult = await verifyDomainService_.verifyDomain(query.playUri);
            if (!verifyDomainResult) {
                res.status(403);
                res.send("Unauthorized domain in playUri");
                return;
            }

            const authTokenData: AuthTokenData = await jwtTokenManager.verifyJWTToken(token, false);
            if (authTokenData.accessToken == undefined) {
                throw Error("Cannot log out, no access token found.");
            }
            // TODO: change that to use end session endpoint
            // Use post logout redirect and id token hint to redirect on the logut session endpoint of the OpenId provider
            // https://openid.net/specs/openid-connect-session-1_0.html#RPLogout
            await openIDClient.logoutUser(authTokenData.accessToken, authTokenData.encryptedRefreshToken);

            // if no redirect, redirect to playUri and connect user to the world
            // if the world is with authentication mandatory, the user will be redirected to the login screen
            // if the world is anonymous or with authentication optional, the user will be connected to the world
            if (!query.redirect) {
                res.json({ location: query.playUri });
                return;
            }

            // save the playUri in cookie to redirect to the world after logout
            res.cookie("playUri", query.playUri, {
                httpOnly: true, // dont let browser javascript access cookie ever
                secure: req.secure, // only use cookie over https
            });
            res.json({ location: query.redirect });
        });
    }
}

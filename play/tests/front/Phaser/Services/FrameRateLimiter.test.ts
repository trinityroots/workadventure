import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writable } from "svelte/store";
import {
    startFrameRateLimiter,
    type FrameLoop,
    HIDDEN_FPS_LIMIT,
    VISIBLE_FPS_LIMIT,
} from "../../../../src/front/Phaser/Services/FrameRateLimiter";

function createLoop(): FrameLoop {
    return { setFPSLimit: vi.fn(), sleep: vi.fn(), wake: vi.fn(), tick: vi.fn() };
}

describe("startFrameRateLimiter", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("stops drawing while reduced and draws again when shown or stopped", () => {
        const setDrawingPaused = vi.fn();
        const reduced = writable(true);
        const stop = startFrameRateLimiter(createLoop(), reduced, setDrawingPaused);
        expect(setDrawingPaused).toHaveBeenLastCalledWith(true);

        reduced.set(false);
        expect(setDrawingPaused).toHaveBeenLastCalledWith(false);

        reduced.set(true);
        stop();
        expect(setDrawingPaused).toHaveBeenLastCalledWith(false);
    });

    it("caps a visible game at the visible fps limit without touching the clock", () => {
        const loop = createLoop();

        startFrameRateLimiter(loop, writable(false), vi.fn());

        expect(loop.setFPSLimit).toHaveBeenCalledWith(VISIBLE_FPS_LIMIT);
        expect(loop.sleep).not.toHaveBeenCalled();
        expect(loop.wake).not.toHaveBeenCalled();
    });

    it("hands a reduced game to a 30 fps timer, which keeps stepping when the browser stops animation frames", () => {
        const loop = createLoop();

        startFrameRateLimiter(loop, writable(true), vi.fn());
        vi.advanceTimersByTime(1000);

        expect(loop.sleep).toHaveBeenCalledOnce();
        expect(loop.tick).toHaveBeenCalledTimes(HIDDEN_FPS_LIMIT);
    });

    it("gives the clock back and restores the visible cap when the game is shown again", () => {
        const loop = createLoop();
        const reduced = writable(true);
        startFrameRateLimiter(loop, reduced, vi.fn());
        vi.advanceTimersByTime(100);
        const ticksWhileReduced = vi.mocked(loop.tick).mock.calls.length;

        reduced.set(false);
        vi.advanceTimersByTime(1000);

        expect(loop.wake).toHaveBeenCalledOnce();
        expect(loop.setFPSLimit).toHaveBeenLastCalledWith(VISIBLE_FPS_LIMIT);
        expect(loop.tick).toHaveBeenCalledTimes(ticksWhileReduced);
    });

    it("stops the timer and hands the clock back when the limiter is stopped", () => {
        const loop = createLoop();
        const stop = startFrameRateLimiter(loop, writable(true), vi.fn());

        stop();
        vi.advanceTimersByTime(1000);

        expect(loop.wake).toHaveBeenCalledOnce();
        expect(loop.tick).not.toHaveBeenCalled();
    });
});

import type { Readable } from "svelte/store";
import type { Core } from "phaser";

export const VISIBLE_FPS_LIMIT = 60;
export const HIDDEN_FPS_LIMIT = 30;

export type FrameLoop = Pick<Core.TimeStep, "setFPSLimit" | "sleep" | "wake" | "tick">;

/**
 * Caps how often the game loop runs so an idle window does not burn CPU at the display's refresh rate.
 *
 * While `reduced` is true (a hidden window) the browser stops delivering animation frames, so Phaser's own clock is
 * put to sleep and a timer steps the loop at HIDDEN_FPS_LIMIT instead: the game keeps applying remote events,
 * only slower. Nobody can see those steps, so `setDrawingPaused` turns rendering off for them. The timer is cleared
 * and Phaser's clock is handed back as soon as `reduced` turns false.
 *
 * Returns a function that stops the limiter.
 */
export function startFrameRateLimiter(
    loop: FrameLoop,
    reduced: Readable<boolean>,
    setDrawingPaused: (paused: boolean) => void,
): () => void {
    let timer: ReturnType<typeof setInterval> | undefined;

    const handBack = () => {
        if (timer !== undefined) {
            setDrawingPaused(false);
            clearInterval(timer);
            timer = undefined;
            loop.wake();
        }
    };

    const unsubscribe = reduced.subscribe((isReduced) => {
        if (!isReduced) {
            // The limit goes first: a sleeping loop only stores it, and wake() then restarts the clock once with it.
            loop.setFPSLimit(VISIBLE_FPS_LIMIT);
            handBack();
        } else if (timer === undefined) {
            loop.sleep();
            setDrawingPaused(true);
            timer = setInterval(() => loop.tick(), Math.round(1000 / HIDDEN_FPS_LIMIT));
        }
    });

    return () => {
        unsubscribe();
        handBack();
    };
}

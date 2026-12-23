import { derived, get, writable } from "svelte/store";
import { focusStore } from "./FocusStore";
import { isTalkingWithOthersStore } from "./IsTalkingWithOthersStore";
import { visibilityStore } from "./VisibilityStore";

/**
 * A store that contains "true" if the webcam should be stopped for privacy reasons - i.e. if the user leaves the page
 * (the window loses focus or the tab is hidden) while nobody is on the other end.
 */
function createPrivacyShutdownStore() {
    const { subscribe, set } = writable(false);

    // A hidden tab never fires a window blur, so being away is either of the two.
    const isAwayStore = derived([focusStore, visibilityStore], ([hasFocus, isVisible]) => !hasFocus || !isVisible);

    // It is ok to not unsubscribe to these stores because they are singletons.
    // eslint-disable-next-line svelte/no-ignored-unsubscribe
    isAwayStore.subscribe((isAway) => {
        if (!isAway) {
            set(false);
        } else if (!get(isTalkingWithOthersStore)) {
            set(true);
        }
    });

    // Once shut down, the devices stay off until the player is back, even if someone shows up in the meantime.
    // eslint-disable-next-line svelte/no-ignored-unsubscribe
    isTalkingWithOthersStore.subscribe((isTalking) => {
        if (!isTalking && get(isAwayStore)) {
            set(true);
        }
    });

    return {
        subscribe,
    };
}

export const privacyShutdownStore = createPrivacyShutdownStore();

import { get } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { focus, visible, talking } = await vi.hoisted(async () => {
    const { writable } = await import("svelte/store");
    return { focus: writable(true), visible: writable(true), talking: writable(false) };
});

vi.mock("../../../src/front/Stores/FocusStore", () => ({ focusStore: focus }));
vi.mock("../../../src/front/Stores/VisibilityStore", () => ({ visibilityStore: visible }));
vi.mock("../../../src/front/Stores/IsTalkingWithOthersStore", () => ({ isTalkingWithOthersStore: talking }));

import { privacyShutdownStore } from "../../../src/front/Stores/PrivacyShutdownStore";

describe("privacyShutdownStore", () => {
    beforeEach(() => {
        focus.set(true);
        visible.set(true);
        talking.set(false);
    });

    it("stays off while the player is present", () => {
        expect(get(privacyShutdownStore)).toBe(false);
    });

    it("shuts down when the window loses focus and nobody is on the other end", () => {
        focus.set(false);

        expect(get(privacyShutdownStore)).toBe(true);
    });

    it("shuts down when the tab is hidden, which never fires a window blur", () => {
        visible.set(false);

        expect(get(privacyShutdownStore)).toBe(true);
    });

    it("keeps the devices while someone is on the other end", () => {
        talking.set(true);

        focus.set(false);

        expect(get(privacyShutdownStore)).toBe(false);
    });

    it("stays shut down when someone shows up while the player is away", () => {
        focus.set(false);

        talking.set(true);

        expect(get(privacyShutdownStore)).toBe(true);
    });

    it("turns off again once the player is back", () => {
        visible.set(false);
        expect(get(privacyShutdownStore)).toBe(true);

        visible.set(true);

        expect(get(privacyShutdownStore)).toBe(false);
    });
});

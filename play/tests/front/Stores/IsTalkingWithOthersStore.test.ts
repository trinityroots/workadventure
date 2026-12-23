import { get, readable } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import { currentPlayerGroupIdStore } from "../../../src/front/Stores/CurrentPlayerGroupStore";
import { screenShareStreamStore, videoStreamStore } from "../../../src/front/Stores/PeerStore";
import { isTalkingWithOthersStore } from "../../../src/front/Stores/IsTalkingWithOthersStore";
import type { VideoBox } from "../../../src/front/Space/VideoBox";

function streamsOf(...userIds: string[]): Map<string, VideoBox> {
    return new Map(userIds.map((id) => [id, {} as VideoBox]));
}

describe("isTalkingWithOthersStore", () => {
    beforeEach(() => {
        currentPlayerGroupIdStore.set(undefined);
        videoStreamStore.forward(readable(streamsOf()));
        screenShareStreamStore.forward(readable(streamsOf()));
    });

    it("is false for a player alone, even when standing in a space that streams their own media", () => {
        expect(get(isTalkingWithOthersStore)).toBe(false);
    });

    it("is true while another participant's stream reaches the player", () => {
        videoStreamStore.forward(readable(streamsOf("other")));

        expect(get(isTalkingWithOthersStore)).toBe(true);
    });

    it("is true while someone shares their screen", () => {
        screenShareStreamStore.forward(readable(streamsOf("other")));

        expect(get(isTalkingWithOthersStore)).toBe(true);
    });

    it("is true inside a bubble", () => {
        currentPlayerGroupIdStore.set(3);

        expect(get(isTalkingWithOthersStore)).toBe(true);
    });
});

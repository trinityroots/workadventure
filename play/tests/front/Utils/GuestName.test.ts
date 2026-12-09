import { describe, expect, it } from "vitest";
import { splitGuestName } from "../../../src/front/Utils/GuestName";

describe("splitGuestName", () => {
    it("separates the pusher's [Guest] suffix from the name", () => {
        expect(splitGuestName("Anna Smith [Guest]")).toEqual({ name: "Anna Smith", isGuest: true });
    });

    it("leaves a normal name alone", () => {
        expect(splitGuestName("Mali")).toEqual({ name: "Mali", isGuest: false });
        expect(splitGuestName("Mali [Guest] Jr")).toEqual({ name: "Mali [Guest] Jr", isGuest: false });
    });
});

const GUEST_SUFFIX = " [Guest]";

/** The pusher appends " [Guest]" to an external guest's name; the UI shows a GUEST chip instead of the text. */
export function splitGuestName(name: string): { name: string; isGuest: boolean } {
    return name.endsWith(GUEST_SUFFIX)
        ? { name: name.slice(0, -GUEST_SUFFIX.length), isGuest: true }
        : { name, isGuest: false };
}

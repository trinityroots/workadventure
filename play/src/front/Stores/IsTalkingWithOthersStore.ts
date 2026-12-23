import { derived } from "svelte/store";
import { currentPlayerGroupIdStore } from "./CurrentPlayerGroupStore";
import { screenShareStreamElementsStore, videoStreamElementsStore } from "./PeerStore";

/**
 * True while another participant is on the other end: a bubble, or a stream that reaches the player.
 * Unlike isInActiveConversationStore, standing alone in a meeting space that streams the player's own media is false.
 */
export const isTalkingWithOthersStore = derived(
    [videoStreamElementsStore, screenShareStreamElementsStore, currentPlayerGroupIdStore],
    ([$videos, $screenShares, $groupId]) => $videos.length > 0 || $screenShares.length > 0 || $groupId !== undefined,
);

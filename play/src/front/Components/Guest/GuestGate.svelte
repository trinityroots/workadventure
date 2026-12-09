<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { fetchGuestStatus, gateStageFor, type GateStage } from "../../Services/guestApproval";

    const STATUS_POLL_MS = 2000;
    /** Long enough to read "Approved", short enough to feel like the door just opened. */
    const JOIN_DELAY_MS = 1200;

    let stage: GateStage = $state("waiting");
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let joinTimer: ReturnType<typeof setTimeout> | undefined;

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
        }
        pollTimer = undefined;
    }

    async function checkStatus() {
        try {
            const next = gateStageFor(await fetchGuestStatus());
            if (next === "waiting" || stage === "joining") {
                return;
            }
            stopPolling();
            stage = next;
            if (next === "joining") {
                joinTimer = setTimeout(() => window.location.reload(), JOIN_DELAY_MS);
            }
        } catch {
            // A network hiccup while waiting: keep the current screen and try again on the next poll.
        }
    }

    onMount(() => {
        checkStatus().catch(() => undefined);
        pollTimer = setInterval(() => {
            checkStatus().catch(() => undefined);
        }, STATUS_POLL_MS);
    });

    onDestroy(() => {
        stopPolling();
        clearTimeout(joinTimer);
    });
</script>

<div class="flex h-dvh w-dvw items-center justify-center bg-contrast p-4 text-white" data-testid="guest-gate">
    <div class="w-[420px] max-w-full rounded-md border border-white/15 bg-black/30 p-8 text-center shadow-xl">
        {#if stage === "waiting" || stage === "joining"}
            <div
                class="mx-auto h-14 w-14 rounded-full border-4 {stage === 'joining'
                    ? 'border-green-500'
                    : 'animate-spin border-white/15 border-t-pop-yellow'}"
                role="status"
                aria-label={stage === "joining" ? "Joining" : "Waiting"}
                data-testid="guest-gate-spinner"
            ></div>
            <h1 class="mt-6 font-mono text-lg font-bold uppercase tracking-wider text-pop-yellow">
                {stage === "joining" ? "Approved, joining…" : "Waiting for approval"}
            </h1>
            <p class="mt-3 text-sm text-white/80">
                {stage === "joining"
                    ? "You are being let in."
                    : "The team member who invited you has been asked to let you in."}
            </p>
            {#if stage === "waiting"}
                <p class="mt-2 text-xs text-white/50">You will join automatically. Please keep this page open.</p>
            {/if}
        {:else if stage === "declined"}
            <h1 class="font-mono text-lg font-bold uppercase tracking-wider text-pop-yellow">Not right now</h1>
            <p class="mt-4 text-sm text-white/80">The team member cannot let you in right now.</p>
        {:else}
            <h1 class="font-mono text-lg font-bold uppercase tracking-wider text-pop-yellow">No answer yet</h1>
            <p class="mt-4 text-sm text-white/80">
                Nobody answered in time. Open your invite link again to ask once more.
            </p>
        {/if}
    </div>
</div>

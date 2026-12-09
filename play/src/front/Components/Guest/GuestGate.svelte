<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { fetchGuestStatus, gateStageFor, type GateStage } from "../../Services/guestApproval";

    const STATUS_POLL_MS = 2000;
    /** Long enough to read "Approved", short enough to feel like the door just opened. */
    const JOIN_DELAY_MS = 1200;

    const STEPS = ["Invited", "Approval", "Joining"] as const;

    let stage = $state<GateStage>("waiting");
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let joinTimer: ReturnType<typeof setTimeout> | undefined;

    /** Index of the step in progress: 1 while waiting, 2 once approved; the final stages stop at the failed step. */
    let current = $derived(stage === "joining" ? 2 : 1);
    let failed = $derived(stage === "declined" || stage === "expired");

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
    <div
        class="w-[440px] max-w-full rounded-md border border-white/15 bg-contrast/95 p-8 text-center shadow-[0_0_0_1px_rgba(0,0,0,.4),0_18px_50px_rgba(0,0,0,.55)] backdrop-blur-md"
    >
        <ol class="mb-8 flex items-center justify-center gap-2 font-mono text-[11px] uppercase tracking-wider">
            {#each STEPS as label, index (label)}
                {@const done = index < current}
                {@const active = index === current}
                <li
                    class="flex items-center gap-2 {done
                        ? 'text-pop-green'
                        : active
                          ? failed
                              ? 'text-pop-red'
                              : 'text-pop-yellow'
                          : 'text-lighter-purple/60'}"
                >
                    <span
                        class="flex h-5 w-5 items-center justify-center rounded-full border text-[10px] {done
                            ? 'border-pop-green bg-pop-green/15'
                            : active
                              ? failed
                                  ? 'border-pop-red bg-pop-red/15'
                                  : 'border-pop-yellow bg-pop-yellow/15'
                              : 'border-light-purple'}"
                    >
                        {done ? "✓" : index + 1}
                    </span>
                    {label}
                </li>
                {#if index < STEPS.length - 1}
                    <li class="h-px w-6 bg-light-purple" aria-hidden="true"></li>
                {/if}
            {/each}
        </ol>

        {#if stage === "waiting" || stage === "joining"}
            <div
                class="mx-auto h-14 w-14 rounded-full border-4 {stage === 'joining'
                    ? 'border-pop-green'
                    : 'animate-spin border-medium-purple border-t-pop-yellow'}"
                role="status"
                aria-label={stage === "joining" ? "Joining" : "Waiting"}
                data-testid="guest-gate-spinner"
            ></div>
            <h1
                class="mt-6 font-mono text-lg font-bold uppercase tracking-wider {stage === 'joining'
                    ? 'text-pop-green'
                    : 'text-pop-yellow'}"
            >
                {stage === "joining" ? "Approved, joining…" : "Waiting for approval"}
            </h1>
            <p class="mt-3 text-sm text-white/80">
                {stage === "joining"
                    ? "You are being let in."
                    : "A team member has been asked to let you in. This page joins you automatically."}
            </p>
            {#if stage === "waiting"}
                <p class="mt-2 text-xs text-lighter-purple">Please keep this page open.</p>
            {/if}
        {:else if stage === "declined"}
            <h1 class="font-mono text-lg font-bold uppercase tracking-wider text-pop-red">Not right now</h1>
            <p class="mt-4 text-sm text-white/80">The team member cannot let you in right now.</p>
        {:else}
            <h1 class="font-mono text-lg font-bold uppercase tracking-wider text-pop-red">No answer yet</h1>
            <p class="mt-4 text-sm text-white/80">
                Nobody answered in time. Open your invite link again to ask once more.
            </p>
        {/if}
    </div>
</div>

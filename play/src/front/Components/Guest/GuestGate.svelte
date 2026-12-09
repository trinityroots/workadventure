<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { fetchGuestStatus, storeAuthToken } from "../../Services/guestApproval";

    type Stage = "waiting" | "declined" | "expired";

    const STATUS_POLL_MS = 2000;

    let stage: Stage = $state("waiting");
    let pollTimer: ReturnType<typeof setInterval> | undefined;

    function stopPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
        }
        pollTimer = undefined;
    }

    async function checkStatus() {
        try {
            const result = await fetchGuestStatus();
            if (result.status === "approved" && result.authToken) {
                stopPolling();
                storeAuthToken(result.authToken);
                window.location.reload();
            } else if (result.status === "declined" || result.status === "expired") {
                stopPolling();
                stage = result.status;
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

    onDestroy(stopPolling);
</script>

<div class="flex h-dvh w-dvw items-center justify-center bg-contrast p-4 text-white" data-testid="guest-gate">
    <div class="w-[420px] max-w-full rounded-md border border-white/15 bg-black/30 p-6 shadow-xl">
        <h1 class="font-mono text-lg font-bold uppercase tracking-wider text-pop-yellow">Welcome, guest</h1>

        {#if stage === "waiting"}
            <p class="mt-4 text-sm text-white/80">Waiting for the team member who invited you to welcome you in…</p>
            <p class="mt-2 text-xs text-white/50">This page updates by itself. Please keep it open.</p>
        {:else if stage === "declined"}
            <p class="mt-4 text-sm text-white/80">The team member cannot let you in right now.</p>
        {:else}
            <p class="mt-4 text-sm text-white/80">
                Nobody answered in time. Open your invite link again to ask once more.
            </p>
        {/if}
    </div>
</div>

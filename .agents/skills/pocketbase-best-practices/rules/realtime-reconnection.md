---
title: Handle Realtime Connection Issues
impact: MEDIUM
impactDescription: Reliable realtime even with network interruptions
tags: realtime, reconnection, resilience, offline
---

## Handle Realtime Connection Issues

Realtime connections can disconnect due to network issues or server restarts. Implement reconnection awareness and state synchronization — but let the SDK handle the transport reconnection.

> Reconnects are by design, not failure: the server sends a disconnect signal after 5 minutes without messages and (v0.38.2+) enforces an absolute ~30 minute connection cap. The SDK automatically reconnects and re-submits active subscriptions (v0.27.1+ added a resubmit fallback). Your job is to **re-sync missed state** after reconnect, not to replace the SDK's reconnect loop.

**Incorrect (fighting the SDK or ignoring missed updates):**

```javascript
// No reconnect awareness - UI shows stale data after a disconnect
pb.collection("posts").subscribe("*", (e) => {
  updateUI(e.record);
});

// Manual retry loop that re-subscribes every subscription on top of the
// SDK's own auto-reconnect - duplicates listeners and races with resubmits
pb.realtime.onDisconnect = () => {
  setTimeout(() => {
    pb.collection("posts").subscribe("*", handleChange);
  }, 1000);
};
```

**Correct (observe connect/disconnect and re-sync missed state):**

```javascript
// Track connection state and re-sync after each (re)connection.
// PB_CONNECT fires on initial connect AND after every reconnect, with a new clientId.
function useRealtimeConnection() {
  const [connected, setConnected] = useState(false);
  const lastSyncRef = useRef(null);

  useEffect(() => {
    let unsubConnect;
    let disposed = false;

    pb.realtime
      .subscribe("PB_CONNECT", (e) => {
        console.log("Realtime connected, client ID:", e.clientId);
        setConnected(true);

        if (lastSyncRef.current) {
          syncMissedUpdates(lastSyncRef.current);
        }
        lastSyncRef.current = new Date();
      })
      .then((unsubscribe) => {
        if (disposed) unsubscribe();
        else unsubConnect = unsubscribe;
      });

    pb.realtime.onDisconnect = (activeSubscriptions) => {
      console.log("Realtime disconnected", activeSubscriptions);
      setConnected(false);
    };

    return () => {
      disposed = true;
      pb.realtime.onDisconnect = undefined;
      unsubConnect?.();
    };
  }, []);

  return { connected };
}

// Re-sync missed updates after reconnection (REST is the source of truth)
async function syncMissedUpdates(since) {
  // Fetch records modified since last sync; keep pages small and paginate
  const updatedPosts = await pb.collection("posts").getList(1, 100, {
    filter: pb.filter("updated > {:since}", { since }),
    sort: "updated",
  });

  // Merge with local state (idempotent replace/upsert)
  updateLocalState(updatedPosts.items);
}
```

**What to keep and what to drop:**

- Keep: `PB_CONNECT` (connected / reconnect + `clientId`), `pb.realtime.onDisconnect(activeSubscriptions)` (toggle offline UI), and a REST re-sync of records changed since the last successful sync.
- Drop: manual exponential backoff, manual `unsubscribe`/re-subscribe loops, and heartbeat timers. The SDK handles reconnection and subscription resubmission; re-subscribing manually can duplicate handlers and race with the SDK.
- On user password / collection secret change, the server force-unsets the auth state of existing realtime connections (v0.38.1+); re-authenticate if protected subscriptions stop receiving events.
- Protected subscriptions respect API rules at message time: after a reconnect with an expired token, refresh auth (`authRefresh`) before relying on protected topics.

Reference: [PocketBase Web API — Realtime](https://pocketbase.io/docs/api-realtime/) · [JS SDK — RealtimeService](https://github.com/pocketbase/js-sdk#realtimeservice)
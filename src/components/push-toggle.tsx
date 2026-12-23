"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { deletePushSubscription, getPushPublicKey, savePushSubscription } from "@/actions/push";

type State = "loading" | "unsupported" | "off" | "on";

export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
      const registration = await navigator.serviceWorker.ready;
      setState((await registration.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);

  async function turnOn() {
    setError(null);
    try {
      const applicationServerKey = await getPushPublicKey();
      if (!applicationServerKey) return setError("Notifications are not set up on the server.");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      await savePushSubscription(subscription.toJSON());
      setState("on");
    } catch {
      setError(Notification.permission === "denied"
        ? "Notifications are blocked. Allow them for this site in your browser settings, then try again."
        : "Could not turn on notifications. Try again.");
    }
  }

  async function turnOff() {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await deletePushSubscription(subscription.endpoint);
      await subscription.unsubscribe();
    }
    setState("off");
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {state === "unsupported"
          ? "On iPhone, first add this app to your Home Screen (Share, then Add to Home Screen), then open it from there."
          : state === "on" ? "This device shows a notification for each new email."
          : "Get a notification on this device for each new email."}
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {state === "off" && <Button size="sm" onClick={() => void turnOn()}>Turn on notifications</Button>}
      {state === "on" && <Button size="sm" variant="outline" onClick={() => void turnOff()}>Turn off</Button>}
    </div>
  );
}

import type { PushSubscription } from "@praxis/domain";
import { subscribe } from "./push-fake.ts";
import { type Deployment, hand, value } from "./seam.ts";

/** A Device with Notifications switched on, by the subscription its browser was given. */
export async function deviceSwitchedOn(deployment: Deployment): Promise<PushSubscription> {
  const subscription = subscribe();
  value(
    await deployment.call(hand, "set_device_notifications", {
      id: crypto.randomUUID(),
      on: true,
      subscription,
      user_agent: "Mozilla/5.0 (iPhone) Version/18.1 Safari/604.1",
    }),
  );
  return subscription;
}

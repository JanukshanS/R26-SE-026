/**
 * Job-offer push notifications for service providers.
 *
 * Dispatch sends a push through Expo (FCM on Android) the moment a job is
 * offered or cancelled, so a provider hears about it with the app closed and
 * the phone locked. This module:
 *   - creates the loud "Job offers" Android channel the push targets,
 *   - asks for notification permission and registers this phone's Expo push
 *     token with dispatch for the signed-in provider,
 *   - unregisters on sign-out, so the next account on this phone doesn't get
 *     the previous provider's offers.
 *
 * Every function here is best-effort and never throws: a provider without
 * push still sees offers on the Available screen, as before.
 */
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { registerPushToken, unregisterPushToken } from "./dispatchApi";

/** Must match JOB_CHANNEL_ID in components/dispatch/src/services/push.ts. */
export const JOB_CHANNEL_ID = "job-offers";

export type PushData = { type?: "job_offer" | "job_cancelled"; incidentId?: string };

// Show job alerts while the app is open too (expo-notifications shows nothing
// in the foreground without a handler). If the insurance claim-upload module
// is also loaded it installs its own handler; both show banners.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const type = (n.request.content.data as PushData | undefined)?.type;
      const job = type === "job_offer" || type === "job_cancelled";
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: job, shouldSetBadge: false };
    },
  });
}

let channelReady = false;
async function ensureJobChannel(): Promise<void> {
  if (Platform.OS !== "android" || channelReady) return;
  await Notifications.setNotificationChannelAsync(JOB_CHANNEL_ID, {
    name: "Job offers",
    description: "New roadside jobs and cancellations. Rings even when Kaduna is closed.",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
    vibrationPattern: [0, 400, 250, 400, 250, 400],
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  channelReady = true;
}

/** This phone's Expo push token, or null (no permission, simulator, web, no network). */
async function getToken(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  await ensureJobChannel();
  const current = await Notifications.getPermissionsAsync();
  let granted = current.granted;
  if (!granted && current.canAskAgain) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return null;
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

let registered: { providerId: string; token: string } | null = null;

/**
 * Register this phone for the provider's job offers. Safe to call on every
 * visit to the Available screen: it is a no-op once done for this provider.
 * Resolves to whether the phone can now receive offers in the background.
 */
export async function registerProviderPush(providerId: string): Promise<boolean> {
  try {
    if (registered?.providerId === providerId) return true;
    const token = await getToken();
    if (!token) return false;
    await registerPushToken(providerId, token, Platform.OS);
    registered = { providerId, token };
    return true;
  } catch {
    return false;
  }
}

/** Sign-out: stop this phone receiving the provider's offers. */
export async function unregisterProviderPush(providerId: string): Promise<void> {
  const token = registered?.providerId === providerId ? registered.token : null;
  registered = null;
  if (!token) return;
  try {
    await unregisterPushToken(providerId, token);
  } catch {
    // The token is replaced the next time anyone registers this phone.
  }
}

/** Whether notifications are switched off for Kaduna, so the screen can say so. */
export async function notificationsBlocked(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const p = await Notifications.getPermissionsAsync();
    return !p.granted && !p.canAskAgain;
  } catch {
    return false;
  }
}

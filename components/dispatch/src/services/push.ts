/**
 * Push notifications to providers' phones through Expo's push service
 * (which delivers through Firebase Cloud Messaging on Android).
 *
 * Without this a provider only sees a job offer while the app is open on the
 * Available screen; with it, the offer rings on a locked phone.
 *
 * Never throws and never blocks dispatch: a push that fails is logged and the
 * job carries on (the acceptance timeout and re-dispatch still apply).
 */
import { config } from '../config';
import { logger } from '../utils/logger';
import { prisma } from '../utils/prisma';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/** Must match the channel the mobile app creates (lib/pushNotifications.ts). */
export const JOB_CHANNEL_ID = 'job-offers';

/** Expo push tokens look like ExponentPushToken[xxxx] (or ExpoPushToken[xxxx]). */
export const isExpoPushToken = (t: string) => /^Expo(nent)?PushToken\[[^\]]{8,}\]$/.test(t);

export interface PushMessage {
  title: string;
  body: string;
  /** Read by the app when the notification is tapped. */
  data: Record<string, string | number | boolean | null>;
  /** Seconds before an undelivered push is dropped (an expired offer is useless). */
  ttl?: number;
}

type Ticket = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

/** Send to every phone registered for the provider. Resolves to how many pushes Expo accepted. */
export async function notifyProvider(providerId: string, message: PushMessage): Promise<number> {
  try {
    const tokens = await prisma.providerPushToken.findMany({ where: { providerId }, select: { token: true } });
    if (tokens.length === 0) return 0;

    const payload = tokens.map(({ token }) => ({
      to: token,
      title: message.title,
      body: message.body,
      data: message.data,
      sound: 'default',
      priority: 'high',
      channelId: JOB_CHANNEL_ID,
      ...(message.ttl ? { ttl: message.ttl } : {}),
    }));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let res: Response;
    try {
      res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          // Only needed if "enhanced push security" is turned on for the Expo project.
          ...(config.push.expoAccessToken ? { Authorization: `Bearer ${config.push.expoAccessToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      logger.warn('Expo push request failed', { providerId, status: res.status });
      return 0;
    }
    const body = (await res.json().catch(() => null)) as { data?: Ticket[] } | null;
    const tickets = body?.data ?? [];

    // A phone that uninstalled the app or revoked permission: forget its token
    // so we stop pushing to it.
    const dead = tickets
      .map((t, i) => (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' ? tokens[i]?.token : null))
      .filter((t): t is string => !!t);
    if (dead.length) await prisma.providerPushToken.deleteMany({ where: { token: { in: dead } } });

    const ok = tickets.filter((t) => t.status === 'ok').length;
    const failed = tickets.filter((t) => t.status === 'error');
    if (failed.length) logger.warn('Some pushes were rejected', { providerId, errors: failed.map((t) => t.details?.error ?? t.message) });
    return ok;
  } catch (err) {
    logger.warn('Push to provider failed', { providerId, error: (err as Error).message });
    return 0;
  }
}

/** "FLAT_TIRE_CHANGE" → "Flat tire change". */
export function serviceLabel(serviceType: string): string {
  const s = serviceType.toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

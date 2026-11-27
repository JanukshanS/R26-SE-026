import { Stack, router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { type PushData } from "@lib/pushNotifications";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { palette } from "@theme/index";
import { I18nProvider } from "@lib/i18n";
import { VehicleProvider } from "@lib/vehicleContext";
import { FEATURES } from "@lib/features";
import { LocationRequiredModal } from "@/components/location-required-modal";
import "@lib/supabase";
import "react-native-reanimated";

/** A tapped job notification (also the one that launched the app) opens the provider's job list. */
function useJobNotificationTaps() {
  useEffect(() => {
    // Notification responses are a native feature; on web the API throws.
    if (Platform.OS === "web") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = (response: Notifications.NotificationResponse | null) => {
      const type = (response?.notification.request.content.data as PushData | undefined)?.type;
      if (type !== "job_offer" && type !== "job_cancelled") return;
      // Next tick: on a cold start from the notification the navigator mounts
      // in this same render, and navigating before it exists is refused.
      timer = setTimeout(() => router.push("/(provider)/available"), 0);
    };
    // The tap that launched the app, then any tap while it runs.
    void Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);
}

export default function RootLayout() {
  useJobNotificationTaps();
  // Supabase restores any persisted session on its own (imported above), so
  // there's nothing to warm here — guests proceed immediately, and a restored
  // session fills in via onAuthStateChange inside VehicleProvider.
  //
  // Mounted here (not just inside (driver)) so shared components like
  // BottomNavBar — now also rendered from (insurance) — can read the signed-in
  // user (e.g. the Profile tab's initials avatar) no matter which route group
  // they're rendered from.
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <I18nProvider>
          <VehicleProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: palette.background },
                // Declared once here rather than per group: only (emergency) and
                // (onboarding) used to set this, so the same push felt different
                // depending on which part of the app you were in.
                animation: "slide_from_right",
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="(onboarding)" />
              <Stack.Screen name="(driver)" />
              <Stack.Screen name="(emergency)" />
              <Stack.Screen name="(provider)" />
              <Stack.Protected guard={FEATURES.insurance}>
                <Stack.Screen name="(insurance)" />
              </Stack.Protected>
            </Stack>
            <StatusBar style="dark" />
            <LocationRequiredModal />
          </VehicleProvider>
        </I18nProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

"use client";

import * as React from "react";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";

import {
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/push-client";
import {
  SettingNote,
  SwitchRow,
} from "@/features/settings/components/settings-ui";

import {
  getNotificationSettingsAction,
  saveNotificationSettingsAction,
  sendTestNotificationAction,
  subscribePushAction,
  unsubscribePushAction,
  type NotificationSettingsView,
} from "../actions/notification-actions";

const FALLBACK_SETTINGS: NotificationSettingsView = {
  dailyReminderEnabled: false,
  reminderTime: "20:00",
  letterAlertsEnabled: false,
  timezoneOffsetMinutes: 0,
};

/**
 * Reminder preferences. Push permission is requested only from a toggle
 * gesture (required on iOS); the subscription is registered with the server
 * before the preference is saved, so a failed permission never shows as "on".
 */
export function NotificationSettings() {
  const [loading, setLoading] = React.useState(true);
  const [configured, setConfigured] = React.useState(false);
  const [publicKey, setPublicKey] = React.useState<string | null>(null);
  const [settings, setSettings] =
    React.useState<NotificationSettingsView>(FALLBACK_SETTINGS);
  const [supported, setSupported] = React.useState(false);
  const [isIOS, setIsIOS] = React.useState(false);
  const [standalone, setStandalone] = React.useState(false);
  const [deviceCount, setDeviceCount] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [testing, setTesting] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    // Detect browser capabilities after the first paint; keeping this out of
    // the synchronous effect body avoids cascading-render warnings.
    const detectCapabilities = window.setTimeout(() => {
      if (cancelled) return;
      setSupported(isPushSupported());
      setIsIOS(/iphone|ipad|ipod/i.test(navigator.userAgent));
      setStandalone(
        window.matchMedia("(display-mode: standalone)").matches ||
          (navigator as Navigator & { standalone?: boolean }).standalone ===
            true,
      );
    }, 0);

    void (async () => {
      const result = await getNotificationSettingsAction();
      if (cancelled) return;
      if (!result.success) {
        toast.error(result.error ?? "Could not load reminder settings.");
      }
      setConfigured(result.configured);
      setPublicKey(result.publicKey);
      setSettings(result.settings);
      setDeviceCount(result.deviceCount);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(detectCapabilities);
    };
  }, []);

  const update = async (next: Partial<NotificationSettingsView>) => {
    const previous = settings;
    const merged = { ...settings, ...next };
    setSettings(merged);
    setSaving(true);

    try {
      const wantsPush =
        merged.dailyReminderEnabled || merged.letterAlertsEnabled;

      if (wantsPush) {
        if (!supported) {
          toast.error("This browser can't show notifications.");
          setSettings(previous);
          return;
        }
        if (!configured || !publicKey) {
          toast.error("Reminders aren't configured on this deployment yet.");
          setSettings(previous);
          return;
        }

        const permission =
          Notification.permission === "default"
            ? await Notification.requestPermission()
            : Notification.permission;
        if (permission !== "granted") {
          toast.error(
            "Notifications are blocked. Allow them in your browser settings.",
          );
          setSettings(previous);
          return;
        }

        const subscription = await subscribeToPush(publicKey);
        if (!subscription) {
          toast.error("Could not register this device for notifications.");
          setSettings(previous);
          return;
        }

        const subscribed = await subscribePushAction(subscription);
        if (!subscribed.success) {
          toast.error(
            subscribed.error ?? "Could not register this device.",
          );
          setSettings(previous);
          return;
        }
        setDeviceCount((count) => Math.max(count, 1));
      } else {
        const endpoint = await unsubscribeFromPush();
        if (endpoint) {
          await unsubscribePushAction(endpoint);
        }
        setDeviceCount(0);
      }

      const timezoneOffsetMinutes = new Date().getTimezoneOffset();
      const saved = await saveNotificationSettingsAction({
        dailyReminderEnabled: merged.dailyReminderEnabled,
        reminderTime: merged.reminderTime,
        letterAlertsEnabled: merged.letterAlertsEnabled,
        timezoneOffsetMinutes,
      });

      if (!saved.success) {
        toast.error(saved.error ?? "Could not save reminders.");
        setSettings(previous);
        return;
      }

      setSettings({ ...merged, timezoneOffsetMinutes });
    } catch {
      toast.error("Could not update reminders.");
      setSettings(previous);
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const result = await sendTestNotificationAction();
      if (!result.success) {
        toast.error(result.error ?? "Could not send a test notification.");
      } else {
        toast.success("Test notification sent.");
      }
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div
        className="text-caption flex items-center gap-2 py-2"
        role="status"
        aria-live="polite"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        Loading reminders…
      </div>
    );
  }

  const disabled = !configured || !supported || saving;
  const iosNeedsInstall = isIOS && !standalone;

  return (
    <div>
      <div className="border-border/60 border-t">
        <SwitchRow
          id="daily-reminder"
          label="Daily writing reminder"
          description="One quiet nudge, only on days you haven't written yet."
          checked={settings.dailyReminderEnabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            void update({ dailyReminderEnabled: checked })
          }
        >
          {settings.dailyReminderEnabled && (
            <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
              <label
                htmlFor="reminder-time"
                className="text-caption whitespace-nowrap"
              >
                Your local time
              </label>
              <Input
                id="reminder-time"
                type="time"
                value={settings.reminderTime}
                disabled={disabled}
                onChange={(event) =>
                  void update({ reminderTime: event.target.value })
                }
                className="text-readout h-10 w-[130px] tabular-nums"
              />
            </div>
          )}
        </SwitchRow>

        <SwitchRow
          id="letter-alerts"
          label="Letters arriving"
          description="Tell me when a letter to my future self has arrived."
          checked={settings.letterAlertsEnabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            void update({ letterAlertsEnabled: checked })
          }
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption" role="status" aria-live="polite">
          {deviceCount > 0
            ? `Active on ${deviceCount} device${deviceCount === 1 ? "" : "s"}.`
            : "This device isn't subscribed yet."}
        </p>
        {deviceCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={sendTest}
            disabled={testing}
            className="gap-1.5"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Send test
          </Button>
        )}
      </div>

      <div className="mt-3 space-y-1.5">
        {!configured && (
          <SettingNote tone="danger">
            Reminders aren&apos;t configured on this deployment yet (missing
            VAPID keys).
          </SettingNote>
        )}
        {!supported && configured && (
          <SettingNote>This browser doesn&apos;t support notifications.</SettingNote>
        )}
        {iosNeedsInstall && (
          <SettingNote>
            On iPhone or iPad, notifications require Withink to be added to the
            Home Screen (iOS 16.4+).
          </SettingNote>
        )}
      </div>
    </div>
  );
}

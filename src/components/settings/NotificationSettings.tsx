"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { saveNotificationPreferences } from "@/app/(tabs)/settings/actions";
import { Section } from "@/components/settings/Section";
import { getOrCreatePushSubscription, pushSupported, savePushSubscription } from "@/lib/pwa/push-subscription";
import type { NotificationPreferences } from "@/types";

type NotificationPrefsState = Omit<NotificationPreferences, "user_id">;

const DEFAULT_NOTIFICATION_PREFS: NotificationPrefsState = {
  enabled: false,
  today_plan_enabled: true,
  today_plan_time: "08:00",
  pending_strava_enabled: true,
  plan_nudge_enabled: true,
  plan_nudge_time: "19:00",
  weekly_review_enabled: true,
  weekly_review_day: 0,
  weekly_review_time: "18:00",
  coach_insight_enabled: true,
  coach_insight_day: 0,
  coach_insight_time: "18:30",
  timezone: "UTC",
};

const NOTIFICATION_DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

function toTimeInput(value: string): string {
  return value.slice(0, 5);
}

function normalizeNotificationPrefs(preferences: NotificationPreferences | null): NotificationPrefsState {
  if (!preferences) return DEFAULT_NOTIFICATION_PREFS;
  return {
    enabled: preferences.enabled,
    today_plan_enabled: preferences.today_plan_enabled,
    today_plan_time: toTimeInput(preferences.today_plan_time),
    pending_strava_enabled: preferences.pending_strava_enabled,
    plan_nudge_enabled: preferences.plan_nudge_enabled,
    plan_nudge_time: toTimeInput(preferences.plan_nudge_time),
    weekly_review_enabled: preferences.weekly_review_enabled,
    weekly_review_day: preferences.weekly_review_day,
    weekly_review_time: toTimeInput(preferences.weekly_review_time),
    coach_insight_enabled: preferences.coach_insight_enabled,
    coach_insight_day: preferences.coach_insight_day,
    coach_insight_time: toTimeInput(preferences.coach_insight_time),
    timezone: preferences.timezone,
  };
}

function NotificationToggle({
  label,
  checked,
  disabled,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <label className="flex items-center justify-between gap-4 text-[0.9375rem]">
        <span className={disabled ? "text-faint" : "text-white"}>{label}</span>
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="switch"
        />
      </label>
      {children && checked && !disabled && <div className="mt-2">{children}</div>}
    </div>
  );
}

export function NotificationSettings({ initialPreferences, subscriptionCount }: {
  initialPreferences: NotificationPreferences | null;
  subscriptionCount: number;
}) {
  const { refresh } = useRouter();
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefsState>(() => normalizeNotificationPrefs(initialPreferences));
  const [notificationStatus, setNotificationStatus] = useState<{
    supported: boolean;
    checked: boolean;
    permission: NotificationPermission | "unsupported";
    saving: boolean;
    message: string | null;
    error: string | null;
  }>({
    supported: false,
    checked: false,
    permission: "unsupported",
    saving: false,
    message: null,
    error: null,
  });
  const webPushPublicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ?? "";

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const supported = pushSupported(webPushPublicKey);

      setNotificationStatus((prev) => ({
        ...prev,
        supported,
        checked: true,
        permission: supported ? Notification.permission : "unsupported",
        error: supported ? null : webPushPublicKey ? null : "Web Push is not configured.",
      }));
    }, 0);

    return () => window.clearTimeout(timer);
  }, [webPushPublicKey]);

  async function enableNotifications() {
    if (notificationStatus.saving) return;
    if (!notificationStatus.supported || !webPushPublicKey) {
      setNotificationStatus((prev) => ({ ...prev, error: "Notifications are not available here.", message: null }));
      return;
    }

    setNotificationStatus((prev) => ({ ...prev, saving: true, error: null, message: null }));

    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNotificationStatus((prev) => ({
          ...prev,
          saving: false,
          permission,
          error: "Notification permission was not granted.",
        }));
        return;
      }

      const subscription = await getOrCreatePushSubscription(webPushPublicKey);
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const response = await savePushSubscription(subscription, { enable: true });

      if (!response.ok) throw new Error("Subscription save failed");

      setNotificationPrefs((prev) => ({ ...prev, enabled: true, timezone }));
      setNotificationStatus({
        supported: true,
        checked: true,
        permission,
        saving: false,
        message: "Notifications enabled.",
        error: null,
      });
      refresh();
    } catch (err) {
      setNotificationStatus((prev) => ({
        ...prev,
        saving: false,
        error: "Failed to enable notifications. Please try again.",
        message: null,
      }));
      console.error("[settings] enable notifications failed", String(err));
    }
  }

  async function disableNotifications() {
    if (notificationStatus.saving) return;
    setNotificationStatus((prev) => ({ ...prev, saving: true, error: null, message: null }));

    try {
      const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : null;
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      const endpoint = subscription?.endpoint;
      if (subscription) await subscription.unsubscribe();

      const response = await fetch("/api/notifications/subscriptions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });

      if (!response.ok) throw new Error("Subscription delete failed");

      setNotificationPrefs((prev) => ({ ...prev, enabled: false }));
      setNotificationStatus((prev) => ({
        ...prev,
        saving: false,
        message: "Notifications disabled.",
        error: null,
      }));
      refresh();
    } catch (err) {
      setNotificationStatus((prev) => ({
        ...prev,
        saving: false,
        error: "Failed to disable notifications. Please try again.",
        message: null,
      }));
      console.error("[settings] disable notifications failed", String(err));
    }
  }

  async function persistNotificationPatch(patch: Partial<NotificationPrefsState>) {
    if (notificationStatus.saving) return;
    const previous = notificationPrefs;
    const next = { ...previous, ...patch };
    setNotificationPrefs(next);
    setNotificationStatus((prev) => ({ ...prev, saving: true, error: null, message: null }));

    const { error } = await saveNotificationPreferences({
      ...next,
      timezone: next.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });

    if (error) {
      setNotificationPrefs(previous);
      setNotificationStatus((prev) => ({
        ...prev,
        saving: false,
        error: "Failed to save notification settings. Please try again.",
      }));
      return;
    }

    setNotificationStatus((prev) => ({
      ...prev,
      saving: false,
      message: "Notification settings saved.",
      error: null,
    }));
    setTimeout(() => setNotificationStatus((prev) => ({ ...prev, message: null })), 2000);
  }

  return (
    <Section title="Notifications">
      <div className="card p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[0.9375rem] font-medium">
              {notificationPrefs.enabled ? "Enabled" : "Disabled"}
            </div>
            <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
              {subscriptionCount > 0
                ? `${subscriptionCount} device${subscriptionCount === 1 ? "" : "s"} subscribed`
                : notificationStatus.checked && !notificationStatus.supported
                ? "Unavailable in this browser"
                : "No subscribed devices"}
            </div>
          </div>
          {notificationPrefs.enabled ? (
            <button
              type="button"
              onClick={() => void disableNotifications()}
              disabled={notificationStatus.saving}
              className="btn btn-danger btn-sm"
            >
              {notificationStatus.saving ? "Saving…" : "Disable"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void enableNotifications()}
              disabled={notificationStatus.saving || !notificationStatus.supported}
              className="btn btn-primary btn-sm"
            >
              {notificationStatus.saving ? "Enabling…" : "Enable"}
            </button>
          )}
        </div>

        {(notificationStatus.message || notificationStatus.error) && (
          <div className={`text-xs ${notificationStatus.error ? "text-bad" : "text-good"}`}>
            {notificationStatus.error ?? notificationStatus.message}
          </div>
        )}

        <div className="-mx-5 h-px bg-line" />

        <div className="divide-y divide-line">
          <NotificationToggle
            label="Today’s plan"
            checked={notificationPrefs.today_plan_enabled}
            disabled={!notificationPrefs.enabled || notificationStatus.saving}
            onChange={(checked) => void persistNotificationPatch({ today_plan_enabled: checked })}
          >
            <input
              aria-label="Today's plan notification time"
              type="time"
              value={notificationPrefs.today_plan_time}
              disabled={!notificationPrefs.enabled || !notificationPrefs.today_plan_enabled || notificationStatus.saving}
              onChange={(e) => void persistNotificationPatch({ today_plan_time: e.target.value })}
              className="field"
            />
          </NotificationToggle>

          <NotificationToggle
            label="Pending Strava links"
            checked={notificationPrefs.pending_strava_enabled}
            disabled={!notificationPrefs.enabled || notificationStatus.saving}
            onChange={(checked) => void persistNotificationPatch({ pending_strava_enabled: checked })}
          />

          <NotificationToggle
            label="Plan nudge"
            checked={notificationPrefs.plan_nudge_enabled}
            disabled={!notificationPrefs.enabled || notificationStatus.saving}
            onChange={(checked) => void persistNotificationPatch({ plan_nudge_enabled: checked })}
          >
            <input
              aria-label="Plan nudge notification time"
              type="time"
              value={notificationPrefs.plan_nudge_time}
              disabled={!notificationPrefs.enabled || !notificationPrefs.plan_nudge_enabled || notificationStatus.saving}
              onChange={(e) => void persistNotificationPatch({ plan_nudge_time: e.target.value })}
              className="field"
            />
          </NotificationToggle>

          <NotificationToggle
            label="Weekly review"
            checked={notificationPrefs.weekly_review_enabled}
            disabled={!notificationPrefs.enabled || notificationStatus.saving}
            onChange={(checked) => void persistNotificationPatch({ weekly_review_enabled: checked })}
          >
            <div className="flex items-center gap-2">
              <select
                value={notificationPrefs.weekly_review_day}
                disabled={!notificationPrefs.enabled || !notificationPrefs.weekly_review_enabled || notificationStatus.saving}
                onChange={(e) => void persistNotificationPatch({ weekly_review_day: Number(e.target.value) })}
                className="field"
              >
                {NOTIFICATION_DAYS.map((day) => (
                  <option key={day.value} value={day.value}>{day.label}</option>
                ))}
              </select>
              <input
                aria-label="Weekly review notification time"
                type="time"
                value={notificationPrefs.weekly_review_time}
                disabled={!notificationPrefs.enabled || !notificationPrefs.weekly_review_enabled || notificationStatus.saving}
                onChange={(e) => void persistNotificationPatch({ weekly_review_time: e.target.value })}
                className="field"
              />
            </div>
          </NotificationToggle>

          <NotificationToggle
            label="Coach check-in"
            checked={notificationPrefs.coach_insight_enabled}
            disabled={!notificationPrefs.enabled || notificationStatus.saving}
            onChange={(checked) => void persistNotificationPatch({ coach_insight_enabled: checked })}
          >
            <div className="flex items-center gap-2">
              <select
                value={notificationPrefs.coach_insight_day}
                disabled={!notificationPrefs.enabled || !notificationPrefs.coach_insight_enabled || notificationStatus.saving}
                onChange={(e) => void persistNotificationPatch({ coach_insight_day: Number(e.target.value) })}
                className="field"
              >
                {NOTIFICATION_DAYS.map((day) => (
                  <option key={day.value} value={day.value}>{day.label}</option>
                ))}
              </select>
              <input
                aria-label="Coach check-in notification time"
                type="time"
                value={notificationPrefs.coach_insight_time}
                disabled={!notificationPrefs.enabled || !notificationPrefs.coach_insight_enabled || notificationStatus.saving}
                onChange={(e) => void persistNotificationPatch({ coach_insight_time: e.target.value })}
                className="field"
              />
            </div>
          </NotificationToggle>
        </div>
      </div>
    </Section>
  );
}

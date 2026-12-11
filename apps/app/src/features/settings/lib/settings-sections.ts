import {
  Bell,
  Cloud,
  CreditCard,
  Database,
  MonitorSmartphone,
  Palette,
  Shield,
  TriangleAlert,
  User,
  type LucideIcon,
} from "lucide-react";

export interface SettingsSectionDefinition {
  id: string;
  title: string;
  icon: LucideIcon;
}

/**
 * One source of truth for the Settings anchors: the section index, the
 * sections themselves and deep-link validation all read this list so they can
 * never drift apart.
 */
export const SETTINGS_SECTIONS: readonly SettingsSectionDefinition[] = [
  { id: "profile", title: "Profile", icon: User },
  { id: "security", title: "Privacy & security", icon: Shield },
  { id: "sync", title: "Sync & backup", icon: Cloud },
  { id: "reminders", title: "Reminders", icon: Bell },
  { id: "install", title: "Install", icon: MonitorSmartphone },
  { id: "appearance", title: "Appearance", icon: Palette },
  { id: "data", title: "Your data", icon: Database },
  { id: "billing", title: "Plan & billing", icon: CreditCard },
  { id: "danger", title: "Delete account", icon: TriangleAlert },
];

const SECTION_IDS = new Set(SETTINGS_SECTIONS.map((section) => section.id));

/**
 * Normalize a location hash (with or without `#`) to a known section id.
 * Older paywall/sync links used `#settings-plan`; they keep working by
 * resolving to the billing section.
 */
export function normalizeSettingsHash(rawHash: string): string | null {
  const id = rawHash.replace(/^#/, "");
  if (!id) return null;
  if (id === "settings-plan") return "billing";
  if (id === "data-export") return "data";
  return SECTION_IDS.has(id) ? id : null;
}

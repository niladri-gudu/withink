"use client";

/**
 * A settings group is the Meridian `SettingSection`: an instrument header on
 * a hairline with the body set against a meridian margin (a phone disclosure,
 * always visible at lg+). The implementation lives in `settings-ui.tsx` so the
 * section header can be composed with the other settings primitives; this
 * module keeps the established name for existing imports.
 */
export { SettingSection as SettingsGroup } from "./settings-ui";

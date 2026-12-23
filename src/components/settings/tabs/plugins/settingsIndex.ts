/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotice } from "@api/Notices";
import { isSettingHidden } from "@api/PluginManager";
import { getCurrentLang, t } from "@utils/i18n";
import { Logger } from "@utils/Logger";
import { relaunch } from "@utils/native";
import { wordsFromCamel, wordsToTitle } from "@utils/text";
import { OptionType, Plugin } from "@utils/types";

import Plugins, { getPluginListInfo } from "~plugins";

import { listItem } from "./listItems";

export interface SettingEntry {
    /** May be a list item, see realPlugin */
    plugin: Plugin;
    key: string;
    title: string;
    description: string;
    /** English and translated text together, so a search in either finds it */
    haystack: string;
}

let index: { lang: string; entries: SettingEntry[]; } | undefined;
let restartAsked = false;

/** Every plugin's settings by name and description. Builds once per language. Only loads the plugins whose settings the build couldn't read */
export function getSettingEntries() {
    const lang = getCurrentLang();
    if (index?.lang === lang) return index.entries;

    const entries: SettingEntry[] = [];
    const add = (plugin: Plugin, key: string, name = "", description = "") => {
        name ||= wordsToTitle(wordsFromCamel(key));
        const title = t(name);
        const translated = description && t(description);

        entries.push({
            plugin,
            key,
            title,
            description: translated,
            haystack: `${name}\n${title}\n${description}\n${translated}`.toLowerCase()
        });
    };

    for (const name of Object.keys(Plugins)) {
        const info = getPluginListInfo(name);
        if (info && (info.h || !info.s)) continue;
        if (info?.o) {
            const item = listItem(name);
            for (const setting of info.o) add(item, ...setting);
            continue;
        }

        let plugin: Plugin;
        try {
            plugin = Plugins[name];
        } catch (e) {
            // needsRestart: its code is gone with a renderer.js replaced while Discord runs. The rest is still searched
            if ((e as { needsRestart?: boolean; } | null)?.needsRestart) askForRestart();
            else new Logger("PluginSearch").error(`Couldn't load ${name}`, e);
            continue;
        }
        const { settings } = plugin;
        if (!settings?.def || plugin.hidden) continue;

        for (const [key, setting] of Object.entries(settings.def)) {
            if (setting.type === OptionType.CUSTOM || setting.type === OptionType.COMPONENT) continue;

            try {
                if (isSettingHidden(settings, setting)) continue;
            } catch {
                // Some decide from the plugin's live state, which isn't there while it's off
            }

            add(plugin, key, setting.displayName, setting.description);
        }
    }

    index = { lang, entries };
    return entries;
}

function askForRestart() {
    if (restartAsked) return;
    restartAsked = true;
    showNotice(t("Endcord was updated. Restart Discord to search every plugin's settings."), t("Restart now"), relaunch);
}

export function searchSettings(query: string) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];

    return getSettingEntries().filter(entry => words.every(word => entry.haystack.includes(word)));
}

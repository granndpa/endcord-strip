/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** The only repository this build takes updates from. install.sh, linux/gui.py and installer/Core name it too */
export const UPDATE_REPO = "granndpa/endcord-strip";
export const UPDATE_REPO_URL = `https://github.com/${UPDATE_REPO}`;
export const RELEASES_URL = `${UPDATE_REPO_URL}/releases`;
export const UPDATE_RAW_URL = `https://raw.githubusercontent.com/${UPDATE_REPO}/main/`;

/** Whether a git remote is that repository, however it was cloned */
export function isOwnRepo(remote: string) {
    const name = remote.trim().toLowerCase().replace(/\/$/, "").replace(/\.git$/, "");
    return ["https://github.com/", "git@github.com:", "ssh://git@github.com/"].some(host => name === host + UPDATE_REPO);
}

/*
 * Endcord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import gitHash from "~git-hash";

export { gitHash };

export const gitHashShort = gitHash.slice(0, 9);
/** Sent to every service Endcord talks to, so it doesn't name anyone's repository */
export const ENDCORD_USER_AGENT = `Endcord/${gitHash}`;

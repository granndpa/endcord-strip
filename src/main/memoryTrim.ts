/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFile } from "child_process";
import { app, BrowserWindow } from "electron";
import { existsSync } from "fs";
import { dirname, join } from "path";

// Most people leave Discord running all day, in the tray, behind a game or on a second screen. Once nobody has used it for a while,
// ask Chromium to behave as if the system were low on memory: it drops decoded images and Blink caches and
// runs a full V8 garbage collection in every process. Nothing visible changes; the memory is simply returned
// to the OS until the window is used again.
// On Windows it then hands what the processes still hold back to Windows as well, which is most of the saving: Chromium drops
// much of its caches by itself after a while. A small helper does it: Windows gives
// those pages to other programs that need memory and brings them back as the window is used again. In Discord's app that's
// native/memory-helper, which the installer puts next to this file; Endcord Desktop has its own (desktop/trim/Trim.cs)
const WORKING_SET_HELPER = process.platform !== "win32" ? null
    : IS_DISCORD_DESKTOP ? join(__dirname, "EndcordMemoryHelper.exe") : join(dirname(process.execPath), "EndcordDesktopTrim.exe");
const FIRST_TRIM_DELAY = 60_000;
const REPEAT_TRIM_INTERVAL = 10 * 60_000;
// The system takes a moment to reclaim pages after Chromium lets go of them
const SETTLE_TIME = 3_000;

export interface MemoryStats {
    usedMb: number;
    /** Measured before and after each trim, so it can stay at zero */
    freedMb: number;
    trims: number;
}

let freedKilobytes = 0;
let trims = 0;

const usedKilobytes = () => app.getAppMetrics().reduce((total, { memory }) => total + memory.workingSetSize, 0);
const toMegabytes = (kilobytes: number) => Math.round(kilobytes / 1024);

async function trim(win: BrowserWindow) {
    if (win.isDestroyed()) return;

    const { debugger: dbg } = win.webContents;
    const wasAttached = dbg.isAttached();
    try {
        if (!wasAttached) dbg.attach("1.3");
        await dbg.sendCommand("Memory.simulatePressureNotification", { level: "critical" });
        await dbg.sendCommand("HeapProfiler.collectGarbage");
    } catch {
        // DevTools or another client may own the debugger; trimming is best effort
    } finally {
        if (!wasAttached && dbg.isAttached()) {
            try { dbg.detach(); } catch { }
        }
    }
}

/** Smart App Control blocks programs it doesn't know, the unsigned helper among them, with an alert at every try */
const isSmartAppControlOn = () => new Promise<boolean>(resolve => execFile(
    join(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe"),
    ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy", "/v", "VerifiedAndReputablePolicyState"],
    { windowsHide: true, timeout: 5_000 },
    // 0 is off, 1 on and 2 evaluating, which blocks nothing. Windows versions without it don't have the value
    (_error, stdout) => resolve(/REG_DWORD\s+0x1\s/.test(stdout))
));

/** Something else didn't let the helper start: it isn't tried again until the app restarts */
let isHelperBlocked = false;

/** The app's processes, the ids Chromium reports, through the helper; skipped where there's no helper or Windows blocks it */
async function emptyWorkingSets() {
    if (!WORKING_SET_HELPER || isHelperBlocked || !existsSync(WORKING_SET_HELPER) || await isSmartAppControlOn()) return;
    const ids = app.getAppMetrics().map(({ pid }) => String(pid));
    const args = IS_DISCORD_DESKTOP ? [process.execPath, ...ids] : ids;
    try {
        await new Promise<void>((resolve, reject) => execFile(WORKING_SET_HELPER, args, { windowsHide: true, timeout: 10_000 }, error => {
            // A number is the helper's own exit code, so it did start; a name like EACCES means it never did
            if (typeof error?.code === "string") reject(error);
            else resolve();
        }));
    } catch {
        isHelperBlocked = true;
    }
}

/** Reading pages back in could make a call stutter, so a call, or a page that can't tell, keeps its memory */
async function isInCall(win: BrowserWindow): Promise<boolean> {
    try {
        // Not the selected voice channel: Discord saves that one, so it's still set after a restart without any call
        return await win.webContents.executeJavaScript("!Endcord.Webpack.Common.RTCConnectionStore.isDisconnected()");
    } catch {
        return true;
    }
}

const isHidden = (win: BrowserWindow) => !win.isVisible() || win.isMinimized();

/** One of the app's windows has the focus; a popped out chat or call runs in the same page as the main window */
const isInUse = (win: BrowserWindow) => !isHidden(win) && BrowserWindow.getFocusedWindow() !== null;

/**
 * Returns the megabytes this trim gave back. workingSets: also hand the pages to Windows, only for a window nobody
 * uses, since one in use would only take them straight back
 */
export async function trimAndMeasure(win: BrowserWindow, { workingSets = false } = {}) {
    const before = usedKilobytes();

    await trim(win);
    await new Promise(resolve => setTimeout(resolve, SETTLE_TIME));
    const isLeft = () => !win.isDestroyed() && !isInUse(win);
    if (workingSets && isLeft() && !await isInCall(win) && isLeft()) await emptyWorkingSets();

    const freed = Math.max(0, before - usedKilobytes());
    freedKilobytes += freed;
    trims++;

    return toMegabytes(freed);
}

export function getMemoryStats(): MemoryStats {
    return { usedMb: toMegabytes(usedKilobytes()), freedMb: toMegabytes(freedKilobytes), trims };
}

export function initMemoryTrim(win: BrowserWindow) {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (delay: number) => {
        clearTimeout(timer);
        const current = timer = setTimeout(async () => {
            // The garbage collection holds the page up for a moment, which would show in a stream someone is watching
            const canTrim = !win.isDestroyed() && !isInUse(win) && (isHidden(win) || !await isInCall(win));
            // Used again in the meantime: another timer runs now, or none until the focus goes
            if (timer !== current) return;
            if (canTrim) await trimAndMeasure(win, { workingSets: true });
            if (timer === current && !win.isDestroyed()) schedule(canTrim ? REPEAT_TRIM_INTERVAL : FIRST_TRIM_DELAY);
        }, delay);
    };

    const onLeft = () => schedule(FIRST_TRIM_DELAY);
    const stop = () => {
        clearTimeout(timer);
        timer = undefined;
    };

    win.on("hide", onLeft);
    win.on("minimize", onLeft);
    win.on("blur", onLeft);
    // Shown or restored without the focus, it's still not in use
    win.on("show", onLeft);
    win.on("restore", onLeft);
    win.on("focus", stop);
    win.on("closed", stop);

    // Started in the tray, the window never sends "hide"
    onLeft();
}

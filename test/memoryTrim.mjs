/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 granndpa and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// When Endcord frees memory on its own (src/main/memoryTrim.ts): only while nobody uses the window, never in a call
// someone may be watching, and in a call with the window hidden the pages stay
import esbuild from "esbuild";
import { EventEmitter } from "events";
import { join } from "path";
import { compileFunction, runInNewContext } from "vm";

const ROOT = join(import.meta.dirname, "..");
const MINUTE = 60_000;

let failed = 0;
function check(name, ok, detail = "") {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${JSON.stringify(detail)}`}`);
    if (!ok) failed++;
}

const { outputFiles } = await esbuild.build({
    entryPoints: [join(ROOT, "src", "main", "memoryTrim.ts")],
    bundle: true, platform: "node", format: "cjs", external: ["electron"], write: false, logLevel: "error",
    define: { IS_DISCORD_DESKTOP: "true" }
});

/** A fresh copy of the module with its own clock, and one window */
function setup() {
    let now = 0, nextId = 1;
    const timers = new Map();
    const log = [];
    const state = { visible: true, minimized: false, focused: true, popoutFocused: false, inCall: false, destroyed: false, pageGone: false, smartAppControl: 0, helperBlocked: false };

    const alive = () => { if (state.destroyed) throw new TypeError("Object has been destroyed"); };
    const win = Object.assign(new EventEmitter(), {
        isDestroyed: () => state.destroyed,
        isVisible: () => { alive(); return state.visible; },
        isMinimized: () => { alive(); return state.minimized; },
        isFocused: () => { alive(); return state.focused; }
    });
    const attached = { value: false };
    const webContents = {
        executeJavaScript: async code => {
            if (state.pageGone) throw new Error("no page");
            // Discord saves the last voice channel, so it stays selected after a restart without any call
            const Common = {
                SelectedChannelStore: { getVoiceChannelId: () => "1" },
                RTCConnectionStore: { isDisconnected: () => !state.inCall, isConnected: () => state.inCall }
            };
            return runInNewContext(code, { Endcord: { Webpack: { Common } } });
        },
        debugger: {
            isAttached: () => attached.value,
            attach() { attached.value = true; },
            detach() { attached.value = false; },
            async sendCommand(name) { if (name === "HeapProfiler.collectGarbage") log.push("trim"); }
        }
    };
    Object.defineProperty(win, "webContents", { get: () => { alive(); return webContents; } });

    const mocks = {
        electron: {
            app: { getAppMetrics: () => [{ pid: 1, memory: { workingSetSize: 1024 } }] },
            BrowserWindow: { getFocusedWindow: () => state.focused || state.popoutFocused ? {} : null }
        },
        child_process: {
            execFile(file, _args, _options, done) {
                if (file.endsWith("reg.exe")) {
                    if (state.smartAppControl === null) return done(new Error("no such value"), "", "");
                    return done(null, `\r\n    VerifiedAndReputablePolicyState    REG_DWORD    0x${state.smartAppControl}\r\n\r\n`, "");
                }
                log.push("hand back");
                // Node throws this one right away instead of passing it on
                if (state.helperBlocked) throw Object.assign(new Error("spawn UNKNOWN"), { code: "UNKNOWN" });
                done(null, "", "");
            }
        },
        fs: { existsSync: () => true },
        path: { join, dirname: p => p }
    };
    const module = { exports: {} };
    compileFunction(outputFiles[0].text, ["require", "module", "exports", "__dirname", "process", "setTimeout", "clearTimeout"])(
        id => mocks[id.replace("node:", "")], module, module.exports, "dist", { platform: "win32", execPath: "Discord.exe", env: {} },
        (fn, delay) => { timers.set(nextId, { at: now + delay, fn }); return nextId++; },
        id => timers.delete(id)
    );

    const settle = () => new Promise(resolve => setImmediate(resolve));
    return {
        state, win, log, timers,
        start: () => module.exports.initMemoryTrim(win),
        /** Changes the window, sends its event and forgets what happened before */
        set(changes, event) { Object.assign(state, changes); log.length = 0; if (event) win.emit(event); },
        async pass(ms) {
            const end = now + ms;
            for (;;) {
                await settle();
                const [id, timer] = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0] ?? [];
                if (!timer) break;
                timers.delete(id);
                now = timer.at;
                timer.fn();
            }
            now = end;
        }
    };
}
const run = async (changes, event, ms = MINUTE + 5000) => {
    const t = setup();
    t.start();
    t.win.emit("focus");
    t.set(changes, event);
    await t.pass(ms);
    return t;
};
const is = (t, ...expected) => JSON.stringify(t.log) === JSON.stringify(expected);

let t = await run({}, null, 30 * MINUTE);
check("a window in use is left alone", is(t), t.log);

t = await run({ focused: false }, "blur");
check("another app in front: caches go and the pages go to Windows", is(t, "trim", "hand back"), t.log);
await t.pass(10 * MINUTE + 5000);
check("and again ten minutes later", is(t, "trim", "hand back", "trim", "hand back"), t.log);

t = await run({ focused: false }, "blur", 50_000);
t.set({ focused: true }, "focus");
await t.pass(30 * MINUTE);
check("back within the minute: nothing happens", is(t), t.log);

t = await run({ focused: false }, "blur", MINUTE + 1000);
Object.assign(t.state, { focused: true });
t.win.emit("focus");
await t.pass(30 * MINUTE);
check("back while it's cleaning: the pages stay", is(t, "trim"), t.log);

t = await run({ focused: false, minimized: true }, "minimize");
check("minimized: the same", is(t, "trim", "hand back"), t.log);
t = setup();
t.set({ focused: false, visible: false });
t.start();
await t.pass(MINUTE + 5000);
check("started in the tray: the same", is(t, "trim", "hand back"), t.log);

t = await run({ focused: false, inCall: true }, "blur", 20 * MINUTE);
check("in a call with the window in view: nothing happens", is(t), t.log);
t.set({ inCall: false });
await t.pass(MINUTE + 5000);
check("the call ended: freed within a minute or so", is(t, "trim", "hand back"), t.log);
t = await run({ focused: false, minimized: true, inCall: true }, "minimize");
check("in a call, minimized: caches go, the pages stay", is(t, "trim"), t.log);

t = await run({ focused: false, popoutFocused: true }, "blur", 20 * MINUTE);
check("a popped out window in use counts as in use", is(t), t.log);
t.set({ popoutFocused: false });
await t.pass(MINUTE + 5000);
check("and once it's left too, memory is freed", is(t, "trim", "hand back"), t.log);

t = await run({ focused: false, pageGone: true }, "blur");
check("a page that doesn't answer is left alone", is(t), t.log);

t = await run({ focused: false, smartAppControl: 1 }, "blur");
check("Smart App Control on: the helper isn't even tried, so Windows shows no alert", is(t, "trim"), t.log);
t.set({ smartAppControl: 0 });
await t.pass(10 * MINUTE + 5000);
check("turned off later: the helper works again without a restart", is(t, "trim", "hand back"), t.log);
for (const [what, smartAppControl] of [["only evaluating", 2], ["not on this Windows", null]]) {
    t = await run({ focused: false, smartAppControl }, "blur");
    check(`Smart App Control ${what}: the helper runs`, is(t, "trim", "hand back"), t.log);
}
t = await run({ focused: false, helperBlocked: true }, "blur", 25 * MINUTE);
check("blocked by something else: tried once, and the caches keep being cleaned", is(t, "trim", "hand back", "trim", "trim"), t.log);

t = await run({ focused: false }, "blur", 59_000);
t.set({ destroyed: true });
await t.pass(30 * MINUTE);
check("a window that closes stops it without an error", is(t) && t.timers.size === 0, [t.log, t.timers.size]);

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);

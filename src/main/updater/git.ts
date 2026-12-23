/*
 * Endcord, a Discord client mod
 * Copyright (c) 2022 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { handleIpc } from "@main/utils/ipc";
import { IpcEvents } from "@shared/IpcEvents";
import { isOwnRepo, UPDATE_REPO_URL } from "@shared/updateSource";
import { execFile as cpExecFile } from "child_process";
import { join } from "path";
import { promisify } from "util";

import { serializeErrors } from "./common";

const ENDCORD_SRC_DIR = join(__dirname, "..");

const execFile = promisify(cpExecFile);

const isFlatpak = process.platform === "linux" && !!process.env.FLATPAK_ID;

if (process.platform === "darwin") process.env.PATH = `/usr/local/bin:${process.env.PATH}`;

function git(...args: string[]) {
    const opts = { cwd: ENDCORD_SRC_DIR };

    if (isFlatpak) return execFile("flatpak-spawn", ["--host", "git", ...args], opts);
    return execFile("git", args, opts);
}

async function getRepo() {
    const res = await git("remote", "get-url", "origin");
    return res.stdout.trim()
        .replace(/git@(.+):/, "https://$1/")
        .replace(/\.git$/, "");
}

/** A pull is built and run, so it only ever comes from our own repository, whatever origin was changed to */
async function requireOwnRepo() {
    const origin = (await git("remote", "get-url", "origin")).stdout.trim();
    if (!isOwnRepo(origin)) throw new Error(`Updates only come from ${UPDATE_REPO_URL}, but origin is ${origin}`);
}

async function calculateGitChanges() {
    await requireOwnRepo();
    await git("fetch", "origin");

    const branch = (await git("branch", "--show-current")).stdout.trim();

    const existsOnOrigin = (await git("ls-remote", "origin", branch)).stdout.length > 0;
    if (!existsOnOrigin) return [];

    const res = await git("log", `HEAD...origin/${branch}`, "--pretty=format:%an/%h/%s");

    const commits = res.stdout.trim();
    return commits ? commits.split("\n").map(line => {
        const [author, hash, ...rest] = line.split("/");
        return {
            hash, author,
            message: rest.join("/").split("\n")[0]
        };
    }) : [];
}

async function pull() {
    await requireOwnRepo();
    // Named, because a branch can be set up to pull from another remote than origin
    const branch = (await git("branch", "--show-current")).stdout.trim();
    const res = await git("pull", "origin", branch);
    return res.stdout.includes("Fast-forward");
}

async function build() {
    const opts = { cwd: ENDCORD_SRC_DIR };

    const command = isFlatpak ? "flatpak-spawn" : "node";
    const args = isFlatpak ? ["--host", "node", "scripts/build/build.mjs"] : ["scripts/build/build.mjs"];

    if (IS_DEV) args.push("--dev");

    const res = await execFile(command, args, opts);

    return !res.stderr.includes("Build failed");
}

handleIpc(IpcEvents.GET_REPO, serializeErrors(getRepo));
handleIpc(IpcEvents.GET_UPDATES, serializeErrors(calculateGitChanges));
handleIpc(IpcEvents.UPDATE, serializeErrors(pull));
handleIpc(IpcEvents.BUILD, serializeErrors(build));

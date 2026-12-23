/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Makes a signed release of this fork.
//
//   node scripts/uploadRelease.mjs [--set-version 4.1.4] [--dry-run] [--push]
//
// 1. Checks the version, the signing key and the updater's tests.
// 2. Builds the desktop files and the self-tested EndcordInstaller.exe (Windows only).
// 3. Writes and signs version.json, with a SHA-256 for each of the four update files.
// 4. Commits dist/ and version.json on main. That commit on GitHub is the update: every install checks version.json there.
//
// --dry-run   steps 1-3 only, nothing is committed
// --push      also push the commit; without it nothing leaves this PC

import { execFileSync } from "child_process";
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
// Kept in step with UPDATE_REPO in src/shared/updateSource.ts
const REPO = "granndpa/endcord-strip";
const UPDATE_FILES = ["patcher.js", "preload.js", "renderer.js", "renderer.css"];
// Never goes in a repo: without it there are no more updates, and whoever has it can ship one
const SIGNING_KEY = process.env.ENDCORD_UPDATE_KEY ?? join(homedir(), ".endcord-strip", "update-signing-key.pem");
const PUBLIC_KEY = join(ROOT, "src", "main", "updater", "updateKey.pem");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const push = args.includes("--push");
const setVersion = args.includes("--set-version") ? args[args.indexOf("--set-version") + 1] : null;

const step = msg => console.log(`\n== ${msg}`);
function fail(msg) {
    console.error(`\nRelease stopped: ${msg}`);
    process.exit(1);
}
const run = (cmd, cmdArgs, env = {}) => execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
const git = (...gitArgs) => execFileSync("git", gitArgs, { cwd: ROOT, encoding: "utf8" }).trim();
const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const readText = (...path) => readFileSync(join(ROOT, ...path), "utf8").replaceAll("\r\n", "\n");

// Keep the payload in sync with isSignedManifest in src/main/updater/http.ts and verify_manifest in install.sh and linux/gui.py
function signManifest({ version, hash, updatedAt, installerSha256, assets }, key) {
    const payload = Buffer.from([version, hash, updatedAt, installerSha256, ...assets.map(a => `${a.name} ${a.sha256}`).sort()].join("\n"));
    const signature = sign("sha256", payload, key);
    if (!verify("sha256", payload, readFileSync(PUBLIC_KEY, "utf8"), signature)) fail("the signature doesn't match the public key clients have");
    return signature.toString("base64");
}

// ---- 1. Checks -------------------------------------------------------------------------------------

if (process.platform !== "win32") fail("the Windows installer is part of a release, so releases are made on Windows");
if (setVersion !== null && !/^\d+\.\d+\.\d+$/.test(setVersion ?? "")) fail(`"${setVersion}" is not a version like 4.1.4`);

if (!dryRun) {
    if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") fail("switch to main first, that's where installs look for updates");
    const remote = git("remote", "get-url", "origin");
    if (!remote.toLowerCase().includes(REPO)) fail(`origin is ${remote}, not ${REPO}`);
    const uncommitted = git("status", "--porcelain");
    if (uncommitted) fail(`commit your changes first, so the release matches a commit:\n${uncommitted}`);
}

if (!existsSync(SIGNING_KEY)) fail(`no update signing key at ${SIGNING_KEY}; set ENDCORD_UPDATE_KEY or restore it from your backup`);
const signingKey = createPrivateKey(readFileSync(SIGNING_KEY, "utf8"));
const publicKey = readText("src", "main", "updater", "updateKey.pem").trim();
if (createPublicKey(signingKey).export({ type: "spki", format: "pem" }).trim() !== publicKey) fail(`${SIGNING_KEY} doesn't match ${PUBLIC_KEY}`);
for (const script of ["install.sh", "linux/gui.py"]) {
    if (!readText(script).includes(publicKey)) fail(`${script} has a different public key than the client`);
}
if (!readText("installer/Core/ReleaseManifest.cs").includes(publicKey.split("\n").slice(1, -1).join(""))) fail("the Windows installer has a different public key than the client");

const installerSource = join(ROOT, "installer", "InstallerGUI.cs");
const packageJsonPath = join(ROOT, "package.json");
if (setVersion) {
    step(`Setting the version to ${setVersion}`);
    writeFileSync(installerSource, readFileSync(installerSource, "utf8")
        .replace(/(AssemblyVersion|AssemblyFileVersion)\("[\d.]+"\)/g, `$1("${setVersion}.0")`)
        .replace(/AssemblyInformationalVersion\("[^"]+"\)/, `AssemblyInformationalVersion("${setVersion}")`));
    writeFileSync(packageJsonPath, readFileSync(packageJsonPath, "utf8").replace(/("version": ")[^"]+"/, `$1${setVersion}"`));
}
const version = readFileSync(installerSource, "utf8").match(/AssemblyInformationalVersion\("([^"]+)"\)/)?.[1];
const packageVersion = JSON.parse(readFileSync(packageJsonPath, "utf8")).version;
if (!version || version !== packageVersion) fail(`InstallerGUI.cs says ${version} but package.json says ${packageVersion}. Use --set-version to set both.`);

step(`Releasing ${version}${dryRun ? " (dry run)" : ""}`);
run(process.execPath, ["test/security.mjs"]);

// ---- 2. Builds -------------------------------------------------------------------------------------

// Clients are built just after this, so they never see their own release as an update
const releasedAt = Date.now();
const buildHash = releasedAt.toString(16).slice(-7);

step("Building the desktop files");
run(process.execPath, ["scripts/build/build.mjs", "--standalone"], { ENDCORD_HASH: buildHash, SOURCE_DATE_EPOCH: String(releasedAt + 1) });

step("Building and testing EndcordInstaller.exe");
run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "scripts/buildInstaller.ps1"]);

// ---- 3. version.json -------------------------------------------------------------------------------

const assets = UPDATE_FILES.map(name => ({
    name,
    url: `https://raw.githubusercontent.com/${REPO}/main/dist/${name}`,
    sha256: sha256(join(DIST, name))
}));
const installerSha256 = sha256(join(ROOT, "EndcordInstaller.exe"));
const manifest = {
    version,
    hash: buildHash,
    updatedAt: releasedAt,
    date: new Date(releasedAt).toISOString(),
    downloadUrl: `https://github.com/${REPO}/releases/latest`,
    installerSha256,
    signature: signManifest({ version, hash: buildHash, updatedAt: releasedAt, installerSha256, assets }, signingKey),
    assets
};
const versionJson = `${JSON.stringify(manifest, null, 2)}\n`;
writeFileSync(join(DIST, "version.json"), versionJson);
step("version.json");
console.log(versionJson);

if (dryRun) {
    console.log("Dry run: nothing was committed. The files are in dist/.");
    process.exit(0);
}

// ---- 4. The release commit -------------------------------------------------------------------------

step("Committing the release");
writeFileSync(join(ROOT, "version.json"), versionJson);
const releasePaths = [...UPDATE_FILES.map(name => `dist/${name}`), "version.json", "package.json", "installer/InstallerGUI.cs"];
// dist/ is gitignored, so the update files are added explicitly
git("add", "-f", "--", ...releasePaths);
git("commit", "-m", `Release ${version}`, "--", ...releasePaths);
console.log(git("log", "--oneline", "-1"));

if (push) {
    step("Pushing");
    run("git", ["push", "origin", "main"]);
    console.log("\nPushed. Every install picks the update up within 15 minutes, or on its next start.");
} else {
    console.log("\nNot pushed. Installs get the update once you run: git push origin main");
}
console.log(`To offer the installer as a download: gh release create v${version} EndcordInstaller.exe --repo ${REPO} --title v${version}`);

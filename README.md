# Endcord strip

An unofficial public fork of [Endcord](https://github.com/Endcord/Endcord), with every automatic update from Endcord removed. It isn't made or supported by the Endcord team.

- Updates only come from this repository, and only when signed with this fork's own key.
- The 22 plugins Endcord tagged as a ban risk are removed.
- License: GPL-3.0-or-later, same as Endcord and Vencord.

## Install this fork (Windows)

1. Download [EndcordInstaller.exe](https://github.com/granndpa/endcord-strip/releases/latest/download/EndcordInstaller.exe), or [EndcordInstaller.zip](https://github.com/granndpa/endcord-strip/releases/latest/download/EndcordInstaller.zip) if the browser blocks it.
2. Close Discord completely, run the installer and start Discord again.

The installer isn't code signed, so Windows may show a "Windows protected your PC" warning. Its SHA-256 is on the [release page](https://github.com/granndpa/endcord-strip/releases/latest), and in the signed `version.json` here.

This fork is only released for Windows. The other downloads further down are Endcord's own, and install the original with Endcord's updater.

Everything below is Endcord's original README, apart from the Windows install, the performance numbers and the build steps.

# Endcord

Endcord is a client mod for Discord. It loads with the official app and adds plugins, themes, and a settings panel inside Discord.

Endcord is a fork of [Vencord](https://github.com/Vendicated/Vencord)

[Website](https://endcord.com) · [Download](https://endcord.com/download) · [Discord](https://discord.gg/endcord)

## Platforms

| Platform | What Endcord runs in | How to get it |
|---|---|---|
| Windows 10 and 11 | Discord's desktop app: Stable, PTB and Canary | `EndcordInstaller.exe` |
| macOS | Discord, PTB or Canary in Applications | `install.sh`, or the installer app `EndcordInstaller-macOS.zip` |
| Linux | Discord's official `.deb`, `.tar.gz` and Flatpak (Stable, PTB, Canary); not Snap | `install.sh` |
| Browser | Discord on the web (discord.com, PTB, Canary) in Chrome, Edge, Brave, Opera and other Chromium browsers | The extension `EndcordWeb.zip`. Firefox isn't supported yet: Mozilla hasn't signed the extension |
| Endcord Desktop (Windows 10 and 11, 64-bit) | Endcord's own app around Discord's web app, no Discord app needed | From [Endcord/EndcordDesktop](https://github.com/Endcord/EndcordDesktop) |
| Android 9 or newer | A separate Endcord app built from the Discord on the phone, no root | Endcord Installer (`.apk`), from [Endcord/endcord-mobile](https://github.com/Endcord/endcord-mobile) |
| iOS and iPadOS 16 or newer | Discord with Endcord inside, sideloaded, no jailbreak | `Endcord.ipa`, from [Endcord/endcord-mobile](https://github.com/Endcord/endcord-mobile) |

Every download is on [endcord.com/download](https://endcord.com/download); the files themselves are on this repository's [latest release](https://github.com/Endcord/Endcord/releases/latest). This repository is the mod for Discord's desktop app and the browser. Endcord Desktop is developed and released in [Endcord/EndcordDesktop](https://github.com/Endcord/EndcordDesktop), and the phone apps in [Endcord/endcord-mobile](https://github.com/Endcord/endcord-mobile). A userscript for Tampermonkey can be built from this repository (`pnpm buildWeb` writes `dist/Endcord.user.js`), but isn't published.

## Install

Close Discord completely before installing, then open it again when the installer finishes.

### Windows

Windows 10 and 11. Stable, PTB, and Canary.

See [Install this fork](#install-this-fork-windows).

### macOS and Linux

macOS: Discord, PTB, or Canary in Applications. Linux: the official `.deb`, `.tar.gz`, or Flatpak; Snap is not supported.

Run this in Terminal:

```sh
sh -c "$(curl -fsSL https://endcord.com/install.sh)"
```

The installer downloads Endcord, checks every file against the release checksums, and patches the Discord installs you pick.

On macOS, the first run may stop with "macOS blocked the change". Open **System Settings > Privacy & Security > App Management**, turn on Terminal, reopen Terminal, and run the command again. When Discord updates itself on macOS, run the installer again and choose **Repair Endcord**. If you'd rather not use Terminal, download [EndcordInstaller-macOS.zip](https://github.com/Endcord/Endcord/releases/latest/download/EndcordInstaller-macOS.zip), unzip it and open Endcord Installer.

### Browser

1. Download [EndcordWeb.zip](https://github.com/Endcord/Endcord/releases/latest/download/EndcordWeb.zip) and unzip it into a folder you keep.
2. Open `chrome://extensions` (`edge://extensions`, `brave://extensions`) and turn on Developer mode.
3. Click **Load unpacked**, choose the folder, and reload discord.com.

### Android and iOS

See [endcord.com/download](https://endcord.com/download#mobile) and [Endcord/endcord-mobile](https://github.com/Endcord/endcord-mobile).

## Uninstall

On Windows, open the installer again and restore the vanilla client.

On macOS and Linux, run the installer again and choose **Uninstall Endcord**. Your Endcord settings stay on disk in case you come back.

## Build

Node.js 22 or newer, and [pnpm](https://pnpm.io).

```sh
git clone https://github.com/granndpa/endcord-strip.git
cd endcord-strip
pnpm install
pnpm build
pnpm inject
```

`pnpm uninject` removes the local install. `pnpm watch` rebuilds while you edit.

## Plugins

Endcord ships with 500 built-in plugins, with every plugin and setting available in English, Turkish, Russian, Spanish and French. Turn them on from the Plugins tab in Discord's settings.

Plugin ideas and fixes go through pull requests. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening one.

## Performance

Endcord strip hands Discord's idle memory back to Windows once you've been in another app for a minute, or Discord has been minimized or in the tray that long. It never does that during a call.

| Discord Stable with Endcord strip | Memory |
|---|---:|
| Just started | about 570 MB |
| Window open, in use | 700 to 1,100 MB |
| Window open, but in another app for over a minute | about 450 MB |
| Hidden in the tray | 260 to 350 MB |

Private memory of all Discord processes together, measured on one Windows 11 laptop on 23 December 2026. Yours will differ with your servers and plugins. In the run with another app in use, it went from about 810 MB to 360 MB and settled at 450 MB; the memory is handed to Windows for other programs, not deleted. 4.1.4 only does this while Discord is hidden. Endcord's own comparison with other mods, made before this fork, is in [benchmark](benchmark/README.md).

## Endcord Desktop

Endcord also has an app of its own: Discord in an Endcord window, with every Endcord plugin, setting and theme, and no Discord desktop app to patch. It has its own repository, [Endcord/EndcordDesktop](https://github.com/Endcord/EndcordDesktop), where it's released and where its issues go. This repository builds the Endcord the app loads (the `endcordDesktop` build), the way it builds the mod.

## Credits

Endcord is built on [Vencord](https://github.com/Vendicated/Vencord) by Vendicated and its contributors. Most of its plugins come from [Equicord](https://github.com/Equicord/Equicord), by the Equicord contributors: Endcord includes every one of them. The code that came from both keeps its authors and its copyright notices. Endcord Desktop is Endcord's own code, written with [Vesktop](https://github.com/Vencord/Vesktop) as the example of what a desktop app around Discord's web app needs, and [arRPC](https://github.com/OpenAsar/arrpc) is what the game activity plugin talks to. Thank you all.

## License

[GPL-3.0-or-later](LICENSE), as Vencord's code requires of everything built on it. Copyright © Vendicated and the Vencord contributors, the Equicord contributors, and the Endcord team. Each file's header names the year it was first written.

Endcord is not affiliated with Discord Inc.

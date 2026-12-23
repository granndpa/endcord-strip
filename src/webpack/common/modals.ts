/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as t from "@endcord/discord-types";
import { filters, findByCodeLazy, LazyComponentWebpack, mapMangledModule, mapMangledModuleLazy } from "@webpack";

export const Modal: t.Modal = findByCodeLazy("leadingLayout:", "actions:", ".message");
// Discord exports a small wrapper around it, so its own code only shows in the module, whose one export it is.
// A LazyComponent draws nothing if a Discord update moves it again; a missing component would take the whole app down
export const ConfirmModal = LazyComponentWebpack(() =>
    mapMangledModule(["onCloseCallback:", "checkboxProps:", '"critical"==='], { ConfirmModal: m => typeof m === "function" }).ConfirmModal
) as unknown as t.ConfirmModal;

// Modal key: "Media Viewer Modal"
export const openMediaModal: (props: t.MediaModalProps) => void = findByCodeLazy("hasMediaOptions", "shouldHideMediaOptions");

const ModalAPI: t.ModalAPI = mapMangledModuleLazy(".modalKey?", {
    openModalLazy: filters.byCode(".modalKey?"),
    openModal: filters.byCode(",instant:"),
    closeModal: filters.byCode(".onCloseCallback()"),
    // ".getState();for" alone also matches a helper that takes a Set of modal keys
    closeAllModals: filters.byCode(/\.getState\(\);for\(let \i in /)
});

export const { openModalLazy, openModal, closeModal, closeAllModals } = ModalAPI;

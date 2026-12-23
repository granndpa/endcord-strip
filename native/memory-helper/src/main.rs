/*
 * Endcord, a Discord client mod
 * Copyright (c) 2026 granndpa and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

//! Hands the memory Discord holds back to Windows while its window is hidden (see src/main/memoryTrim.ts).
//! Usage: EndcordMemoryHelper.exe <path of Discord.exe> <process id>...
//! Prints how many processes it trimmed. No network, no files, and it only touches processes running that exact exe.

#![cfg_attr(not(test), windows_subsystem = "windows")]

use std::{env, ffi::c_void, io::Write, process::ExitCode};

type Handle = *mut c_void;

const PROCESS_SET_QUOTA: u32 = 0x0100;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const MAX_PATH_UNITS: usize = 32_768;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
    fn CloseHandle(handle: Handle) -> i32;
    fn QueryFullProcessImageNameW(process: Handle, flags: u32, name: *mut u16, size: *mut u32) -> i32;
    fn K32EmptyWorkingSet(process: Handle) -> i32;
}

struct Process(Handle);

impl Process {
    fn open(pid: u32) -> Option<Self> {
        // SAFETY: no pointers go in, and a failed open gives null, which is checked
        let handle = unsafe { OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        (!handle.is_null()).then(|| Self(handle))
    }

    fn exe(&self) -> Option<String> {
        let mut name = vec![0u16; MAX_PATH_UNITS];
        let mut size = name.len() as u32;
        // SAFETY: the handle is open, and size holds the length of the buffer
        let ok = unsafe { QueryFullProcessImageNameW(self.0, 0, name.as_mut_ptr(), &mut size) };
        (ok != 0).then(|| String::from_utf16_lossy(&name[..size as usize]))
    }

    fn trim(&self) -> bool {
        // SAFETY: the handle is open and has the access this call needs
        unsafe { K32EmptyWorkingSet(self.0) != 0 }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        // SAFETY: the handle came from OpenProcess and is closed once
        unsafe { CloseHandle(self.0) };
    }
}

fn same_path(a: &str, b: &str) -> bool {
    let plain = |path: &str| path.replace('/', "\\").to_lowercase();
    plain(a) == plain(b)
}

/// Windows reuses process ids, so an id that now belongs to another program is left alone
fn trim_if(pid: u32, exe: &str) -> bool {
    Process::open(pid).is_some_and(|process| process.exe().is_some_and(|path| same_path(&path, exe)) && process.trim())
}

fn main() -> ExitCode {
    let mut args = env::args_os().skip(1).map(|arg| arg.to_string_lossy().into_owned());
    let Some(exe) = args.next() else { return ExitCode::from(2) };
    let Ok(pids) = args.map(|arg| arg.parse()).collect::<Result<Vec<u32>, _>>() else { return ExitCode::from(2) };

    let trimmed = pids.into_iter().filter(|&pid| trim_if(pid, &exe)).count();
    let _ = writeln!(std::io::stdout(), "{trimmed}");
    if trimmed > 0 { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn own_exe() -> String {
        env::current_exe().unwrap().to_string_lossy().into_owned()
    }

    #[test]
    fn trims_a_process_of_the_given_exe() {
        assert!(trim_if(std::process::id(), &own_exe()));
    }

    #[test]
    fn leaves_other_programs_alone() {
        assert!(!trim_if(std::process::id(), r"C:\Windows\explorer.exe"));
    }

    #[test]
    fn a_missing_process_is_not_an_error() {
        assert!(!trim_if(u32::MAX - 3, &own_exe()));
    }

    #[test]
    fn paths_match_whatever_their_case_and_slashes() {
        assert!(same_path(r"C:\Apps\Discord.exe", "c:/apps/discord.EXE"));
        assert!(!same_path(r"C:\Apps\Discord.exe", r"C:\Apps\Discord.exe.bak"));
    }
}

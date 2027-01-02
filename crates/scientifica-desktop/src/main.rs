// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Clean-room Scientifica Native Desktop App (Zed GPUI 0.3 Apache-2.0 + PDFium + SQLite WAL).

mod app;
mod command_palette;
mod pdf_viewer;
mod studios;
mod theme;

use crate::app::{QuitApp, ScientificaWorkbench, TogglePalette, ToggleSearch, ToggleTheme};
use gpui::{
    App, Bounds, KeyBinding, TitlebarOptions, WindowBounds, WindowOptions, prelude::*, px, size,
};
use gpui_platform::application;

fn main() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let sync_uri: Option<String> = raw_args
        .iter()
        .find(|a| a.starts_with("scientifica://sync"))
        .cloned();
    let initial_files: Vec<std::path::PathBuf> = std::env::args_os()
        .skip(1)
        .map(std::path::PathBuf::from)
        .filter(|p| p.exists())
        .collect();

    application().run(move |cx: &mut App| {
        cx.bind_keys([
            KeyBinding::new("cmd-k", TogglePalette, None),
            KeyBinding::new("ctrl-k", TogglePalette, None),
            KeyBinding::new("cmd-f", ToggleSearch, None),
            KeyBinding::new("ctrl-f", ToggleSearch, None),
            KeyBinding::new("cmd-shift-t", ToggleTheme, None),
            KeyBinding::new("ctrl-shift-t", ToggleTheme, None),
            KeyBinding::new("cmd-q", QuitApp, None),
            KeyBinding::new("ctrl-q", QuitApp, None),
        ]);

        cx.on_window_closed(|cx, _window_id| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();

        let bounds = Bounds::centered(None, size(px(1360.0), px(860.0)), cx);
        let startup_paths = initial_files.clone();
        let startup_sync = sync_uri.clone();

        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions {
                    title: Some("Scientifica — Archival Scientific Workbench".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
            move |window, cx| {
                cx.activate(true);
                cx.new(|cx| {
                    let mut view = ScientificaWorkbench::new_with_files(cx, startup_paths, Some(window));
                    if let Some(ref uri) = startup_sync {
                        view.connect_sync_uri(uri);
                    }
                    view.focus_handle().focus(window, cx);
                    view
                })
            },
        )
        .detach_and_log_err(cx);
    });
}

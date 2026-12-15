use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::DialogExt;

const ENTROPY: &[u8] = b"greencodes.cofre.v1";
const MAX_BACKUP: u64 = 64 * 1024;
const RPC_ALLOWED: &[&str] = &[
    "https://api.mainnet-beta.solana.com",
    "https://api.devnet.solana.com",
];

#[tauri::command]
async fn rpc_post(url: String, body: String) -> Result<String, String> {
    if !RPC_ALLOWED.contains(&url.trim_end_matches('/')) {
        return Err("Endpoint não permitido".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        ureq::post(&url)
            .set("Content-Type", "application/json")
            .timeout(std::time::Duration::from_secs(30))
            .send_string(&body)
            .map_err(|e| e.to_string())?
            .into_string()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod dpapi {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    fn blob(data: &[u8]) -> Result<CRYPT_INTEGER_BLOB, String> {
        let len = u32::try_from(data.len()).map_err(|_| "Dados excedem o limite suportado".to_string())?;
        Ok(CRYPT_INTEGER_BLOB {
            cbData: len,
            pbData: data.as_ptr() as *mut u8,
        })
    }

    fn empty() -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        }
    }

    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        let len = out.cbData as usize;
        let bytes = if out.pbData.is_null() || len == 0 {
            Vec::new()
        } else {
            let v = std::slice::from_raw_parts(out.pbData, len).to_vec();
            std::ptr::write_bytes(out.pbData, 0, len);
            v
        };
        LocalFree(out.pbData as _);
        bytes
    }

    pub fn protect(data: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data)?;
        let extra = blob(entropy)?;
        let mut out = empty();
        let ok = unsafe {
            CryptProtectData(
                &input,
                std::ptr::null(),
                &extra,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err("Não foi possível proteger os dados".into());
        }
        Ok(unsafe { take(out) })
    }

    pub fn unprotect(data: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data)?;
        let extra = blob(entropy)?;
        let mut out = empty();
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                &extra,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err("Dados de outro usuário ou computador".into());
        }
        Ok(unsafe { take(out) })
    }
}

fn file_for(name: &str) -> Result<&'static str, String> {
    match name {
        "vault" => Ok("vault.bin"),
        "session" => Ok("session.bin"),
        _ => Err("Recurso desconhecido".into()),
    }
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

fn write_atomic(path: &Path, data: &[u8]) -> Result<(), String> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = parent.join(format!(".{}.{}.{}.tmp", file_name, std::process::id(), seq));
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(err.to_string());
    }
    Ok(())
}

#[cfg(windows)]
fn seal(_name: &str, data: &[u8]) -> Result<Vec<u8>, String> {
    dpapi::protect(data, ENTROPY)
}

#[cfg(windows)]
fn unseal(_name: &str, data: &[u8]) -> Result<Vec<u8>, String> {
    dpapi::unprotect(data, ENTROPY)
}

#[cfg(not(windows))]
fn seal(name: &str, data: &[u8]) -> Result<Vec<u8>, String> {
    let _ = ENTROPY;
    if name == "session" {
        return Err("Disponível apenas no Windows".into());
    }
    Ok(data.to_vec())
}

#[cfg(not(windows))]
fn unseal(name: &str, data: &[u8]) -> Result<Vec<u8>, String> {
    seal(name, data)
}

#[tauri::command]
async fn store_get(app: AppHandle, name: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = data_dir(&app)?.join(file_for(&name)?);
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read(&path).map_err(|e| e.to_string())?;
        let plain = unseal(&name, &raw)?;
        String::from_utf8(plain).map(Some).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn store_set(app: AppHandle, name: String, value: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = data_dir(&app)?.join(file_for(&name)?);
        let sealed = seal(&name, value.as_bytes())?;
        write_atomic(&path, &sealed)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn store_delete(app: AppHandle, name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = data_dir(&app)?.join(file_for(&name)?);
        if path.exists() {
            fs::remove_file(path).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn remember_supported() -> bool {
    cfg!(windows)
}

#[tauri::command]
fn set_capture_protection(window: WebviewWindow, on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE,
        };
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let mode = if on { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
        if unsafe { SetWindowDisplayAffinity(hwnd.0 as _, mode) } == 0 {
            return Err("Não foi possível alterar a proteção de captura".into());
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, on);
    }
    Ok(())
}

#[tauri::command]
async fn backup_export(app: AppHandle, data: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Backup GreenCodes Wallet", &["gcwallet", "cofre"])
            .set_file_name("greencodes-wallet.gcwallet")
            .blocking_save_file();
        let Some(target) = picked else {
            return Ok(false);
        };
        let path = target.into_path().map_err(|e| e.to_string())?;
        write_atomic(&path, data.as_bytes())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_import(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .add_filter("Backup GreenCodes Wallet", &["gcwallet", "cofre"])
            .blocking_pick_file();
        let Some(source) = picked else {
            return Ok(None);
        };
        let path = source.into_path().map_err(|e| e.to_string())?;
        let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size > MAX_BACKUP {
            return Err("Arquivo de backup inválido".into());
        }
        fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn autostart_get(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn autostart_set(app: AppHandle, on: bool) -> Result<(), String> {
    let launcher = app.autolaunch();
    let result = if on { launcher.enable() } else { launcher.disable() };
    result.map_err(|e| e.to_string())
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn first_run_autostart(app: &AppHandle) {
    let Ok(dir) = data_dir(app) else { return };
    let marker = dir.join("autostart.init");
    if marker.exists() {
        return;
    }
    let _ = app.autolaunch().enable();
    let _ = fs::write(marker, b"1");
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir GreenCodes Wallet", true, None::<&str>)?;
    let lock = MenuItem::with_id(app, "lock", "Bloquear carteira", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &lock, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("GreenCodes Wallet")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "lock" => {
                let _ = app.emit("cofre://lock", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let handle = app.handle();
            build_tray(handle)?;
            first_run_autostart(handle);
            if !std::env::args().any(|arg| arg == "--hidden") {
                show_main(handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            store_get,
            store_set,
            store_delete,
            remember_supported,
            set_capture_protection,
            backup_export,
            backup_import,
            autostart_get,
            autostart_set,
            rpc_post
        ])
        .run(tauri::generate_context!())
        .expect("falha ao iniciar a GreenCodes Wallet");
}

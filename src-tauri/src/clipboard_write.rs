//! Keep native clipboard transactions synchronous. Never hold a clipboard across an await.
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

pub(crate) static ACCESS: Mutex<()> = Mutex::new(());
const BUSY: &str = "剪贴板暂时不可用，请稍后重试";

// A clipboard manager or a remote desktop may own the clipboard briefly. Each attempt
// must release all OS handles before sleeping. Never retry later in a background job.
fn write(mut attempt: impl FnMut() -> bool) -> Result<(), String> {
    for delay in [0, 8, 20, 45, 80] {
        if delay != 0 {
            std::thread::sleep(Duration::from_millis(delay));
        }
        if let Ok(_guard) = ACCESS.try_lock() {
            if attempt() {
                crate::clipboard::note_internal_copy();
                return Ok(());
            }
        }
    }
    Err(BUSY.into())
}

#[cfg(windows)]
mod platform {
    use super::*;
    use clipboard_win::{raw, Clipboard};
    use tauri::Manager;
    use windows::Win32::System::Ole::CF_DIBV5;

    // The launcher outlives transient screenshot windows. After EmptyClipboard the
    // supplied HWND owns the clipboard, including while the launcher is hidden.
    fn publish(app: &AppHandle, put: impl Fn() -> bool) -> Result<(), String> {
        let main = app.get_webview_window("main").ok_or(BUSY)?;
        let owner = main.hwnd().map_err(|_| BUSY)?;
        write(|| {
            let Ok(_open) = Clipboard::new_for(owner.0) else {
                return false;
            };
            clipboard_win::empty().is_ok() && put()
        })
    }

    pub fn text(app: &AppHandle, value: &str) -> Result<(), String> {
        publish(app, || {
            raw::set_string_with(value, clipboard_win::options::NoClear).is_ok()
        })
    }

    pub fn files(app: &AppHandle, paths: &[String]) -> Result<(), String> {
        publish(app, || {
            raw::set_file_list_with(paths, clipboard_win::options::NoClear).is_ok()
        })
    }

    // Legacy paste targets expect a positive-height, bottom-up BGRA DIB. Fill the
    // BITMAPV5HEADER explicitly in little endian without casting unaligned pixel buffers.
    fn dib(image: &arboard::ImageData<'_>) -> Result<Vec<u8>, String> {
        const HEADER: usize = 124;
        let (w, h) = (image.width, image.height);
        let len = image.bytes.len();
        if w == 0
            || h == 0
            || len > u32::MAX as usize
            || w.checked_mul(h).and_then(|pixels| pixels.checked_mul(4)) != Some(len)
        {
            return Err("图片尺寸无效".into());
        }
        let mut bytes = Vec::with_capacity(HEADER + len);
        bytes.resize(HEADER, 0);
        for (offset, word) in [
            (0, HEADER as u32),
            (4, w as u32),
            (8, h as u32),
            (12, (32 << 16) | 1), // 1 plane, 32 bits per pixel
            (16, 3),
            (20, len as u32), // BI_BITFIELDS
            (40, 0xff0000),
            (44, 0xff00),
            (48, 0xff),
            (52, 0xff000000),
            (56, 0x73524742),
            (108, 4), // sRGB, LCS_GM_IMAGES
        ] {
            bytes[offset..offset + 4].copy_from_slice(&word.to_le_bytes());
        }
        for row in image.bytes.chunks_exact(w * 4).rev() {
            bytes.extend_from_slice(row);
        }
        for pixel in bytes[HEADER..].chunks_exact_mut(4) {
            pixel.swap(0, 2);
        }
        Ok(bytes)
    }

    // Reuse the flattened PNG from the editor. Prepare both formats before opening
    // the clipboard and preserve a successful format if the second one is rejected.
    pub fn image(
        app: &AppHandle,
        image: arboard::ImageData<'_>,
        png: Option<&[u8]>,
    ) -> Result<(), String> {
        let pixels = dib(&image)?;
        let mut encoded = Vec::new();
        let png = match png {
            Some(data) => data,
            None => {
                use image::ImageEncoder;
                image::codecs::png::PngEncoder::new(&mut encoded)
                    .write_image(
                        &image.bytes,
                        image.width as u32,
                        image.height as u32,
                        image::ExtendedColorType::Rgba8,
                    )
                    .map_err(|_| "图片编码失败")?;
                &encoded
            }
        };
        let format = clipboard_win::register_format("PNG");
        publish(app, || {
            let compressed = format.is_some_and(|id| raw::set_without_clear(id.get(), png).is_ok());
            let bitmap = raw::set_without_clear(CF_DIBV5.0 as u32, &pixels).is_ok();
            compressed || bitmap
        })
    }

    #[test]
    fn image_keeps_alpha_and_reverses_rows_for_windows_paste() {
        let mut sample = arboard::ImageData {
            width: 1,
            height: 2,
            bytes: std::borrow::Cow::Borrowed(&[1, 2, 3, 4, 5, 6, 7, 8]),
        };
        let data = dib(&sample).unwrap();
        assert_eq!(&data[124..], &[7, 6, 5, 8, 3, 2, 1, 4]);
        assert_eq!(&data[12..16], &[1, 0, 32, 0]);
        sample.width = usize::MAX;
        assert!(dib(&sample).is_err());
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;
    // Recreate the pasteboard client on every retry, including after macOS writeObjects fails.
    pub fn image(
        _: &AppHandle,
        image: arboard::ImageData<'_>,
        _: Option<&[u8]>,
    ) -> Result<(), String> {
        write(|| {
            arboard::Clipboard::new()
                .and_then(|mut cb| {
                    cb.set_image(arboard::ImageData {
                        bytes: std::borrow::Cow::Borrowed(&image.bytes),
                        width: image.width,
                        height: image.height,
                    })
                })
                .is_ok()
        })
    }

    pub fn text(_: &AppHandle, value: &str) -> Result<(), String> {
        write(|| {
            arboard::Clipboard::new()
                .and_then(|mut cb| cb.set_text(value))
                .is_ok()
        })
    }

    pub fn files(_: &AppHandle, paths: &[String]) -> Result<(), String> {
        write(|| {
            arboard::Clipboard::new()
                .and_then(|mut cb| cb.set().file_list(paths))
                .is_ok()
        })
    }
}
pub use platform::{files, image, text};

#[test]
fn retries_stop_on_success_and_never_queue_a_delayed_overwrite() {
    let mut calls = 0;
    write(|| {
        calls += 1;
        calls == 3
    })
    .unwrap();
    assert_eq!(calls, 3);
    calls = 0;
    assert!(write(|| {
        calls += 1;
        false
    })
    .is_err());
    assert_eq!(calls, 5);
}

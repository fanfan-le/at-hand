use calamine::{open_workbook_auto, Reader};
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::process::Command;

const MAX_TEXT_BYTES: usize = 200_000;
const MAX_CONTENT_CHARS: usize = 24_000;

pub fn is_supported_ext(ext: &str) -> bool {
    matches!(
        ext,
        "txt"
            | "md"
            | "markdown"
            | "json"
            | "yaml"
            | "yml"
            | "toml"
            | "csv"
            | "tsv"
            | "log"
            | "xml"
            | "html"
            | "htm"
            | "ini"
            | "conf"
            | "cfg"
            | "sql"
            | "sh"
            | "bash"
            | "zsh"
            | "ps1"
            | "rs"
            | "ts"
            | "tsx"
            | "js"
            | "jsx"
            | "py"
            | "go"
            | "java"
            | "vue"
            | "css"
            | "pdf"
            | "docx"
            | "xlsx"
            | "xls"
            | "ods"
            | "pptx"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "bmp"
    )
}

pub fn is_image_ext(ext: &str) -> bool {
    matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "bmp")
}

pub fn extract_file_content(path: &Path, ext: &str, enable_ocr: bool) -> (String, bool) {
    let raw = match ext {
        "pdf" => (extract_pdf(path), false),
        "docx" => (extract_docx(path), false),
        "pptx" => (extract_pptx(path), false),
        "xlsx" | "xls" | "ods" => (extract_excel(path), false),
        e if is_image_ext(e) => {
            if enable_ocr {
                let text = extract_image_ocr(path);
                let used = !text.trim().is_empty();
                (text, used)
            } else {
                (String::new(), false)
            }
        }
        _ => (extract_plain_text(path), false),
    };

    let cleaned = truncate_chars(&collapse_whitespace(&raw.0), MAX_CONTENT_CHARS);
    (cleaned, raw.1)
}

fn collapse_whitespace(input: &str) -> String {
    let mut out = String::with_capacity(input.len().min(MAX_TEXT_BYTES));
    let mut prev_space = false;
    for ch in input.chars() {
        if ch == '\0' {
            continue;
        }
        if ch.is_whitespace() {
            if !prev_space {
                out.push(if ch == '\n' { '\n' } else { ' ' });
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out.trim().to_string()
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        s.chars().take(max_chars).collect()
    }
}

fn extract_plain_text(path: &Path) -> String {
    let Ok(mut file) = File::open(path) else {
        return String::new();
    };
    let mut buf = vec![0u8; MAX_TEXT_BYTES];
    let Ok(n) = file.read(&mut buf) else {
        return String::new();
    };
    buf.truncate(n);
    String::from_utf8_lossy(&buf).into_owned()
}

// Unsupported font encodings may panic. Keep the filename searchable and continue indexing.
fn extract_pdf(path: &Path) -> String {
    let path_buf = path.to_path_buf();
    let res = std::panic::catch_unwind(move || pdf_extract::extract_text(&path_buf));
    match res {
        Ok(Ok(text)) => text,
        _ => String::new(),
    }
}

fn extract_docx(path: &Path) -> String {
    let Ok(file) = File::open(path) else {
        return String::new();
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return String::new();
    };
    let Ok(mut doc_xml) = archive.by_name("word/document.xml") else {
        return String::new();
    };
    let mut xml = String::new();
    if doc_xml.read_to_string(&mut xml).is_err() {
        return String::new();
    }
    extract_xml_text(&xml, b"w:t", b"w:p")
}

fn extract_pptx(path: &Path) -> String {
    let Ok(file) = File::open(path) else {
        return String::new();
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return String::new();
    };
    let mut slide_names: Vec<String> = (0..archive.len())
        .filter_map(|i| {
            let name = archive.by_index(i).ok()?.name().to_string();
            if name.starts_with("ppt/slides/slide") && name.ends_with(".xml") {
                Some(name)
            } else {
                None
            }
        })
        .collect();

    slide_names.sort_by_key(|name| {
        name.trim_start_matches("ppt/slides/slide")
            .trim_end_matches(".xml")
            .parse::<u32>()
            .unwrap_or(9999)
    });

    let mut out = String::new();
    for (idx, name) in slide_names.iter().enumerate() {
        if let Ok(mut entry) = archive.by_name(name) {
            let mut xml = String::new();
            if entry.read_to_string(&mut xml).is_ok() {
                let text = extract_xml_text(&xml, b"a:t", b"a:p");
                if !text.trim().is_empty() {
                    out.push_str(&format!("[第{}页] {}\n", idx + 1, text.trim()));
                }
            }
        }
        if out.len() > MAX_TEXT_BYTES {
            break;
        }
    }
    out
}

fn extract_xml_text(xml: &str, text_tag: &[u8], para_tag: &[u8]) -> String {
    let mut reader = XmlReader::from_str(xml);
    let mut out = String::new();
    let mut in_text = false;
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                if e.name().as_ref() == text_tag {
                    in_text = true;
                }
            }
            Ok(Event::End(e)) => {
                if e.name().as_ref() == text_tag {
                    in_text = false;
                } else if e.name().as_ref() == para_tag {
                    out.push('\n');
                }
            }
            Ok(Event::Text(e)) if in_text => {
                if let Ok(t) = e.unescape() {
                    out.push_str(&t);
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
        if out.len() > MAX_TEXT_BYTES {
            break;
        }
    }
    out
}

fn extract_excel(path: &Path) -> String {
    let Ok(mut workbook) = open_workbook_auto(path) else {
        return String::new();
    };
    let sheet_names = workbook.sheet_names().to_owned();
    let mut out = String::new();
    for name in sheet_names {
        if let Ok(range) = workbook.worksheet_range(&name) {
            out.push_str(&format!("[工作表: {}]\n", name));
            for row in range.rows().take(400) {
                let cells: Vec<String> = row
                    .iter()
                    .map(|c| c.to_string().trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect();
                if !cells.is_empty() {
                    out.push_str(&cells.join(" | "));
                    out.push('\n');
                }
                if out.len() > MAX_TEXT_BYTES {
                    return out;
                }
            }
        }
    }
    out
}

/// Zero-bloat native offline OCR:
/// - macOS: built-in Vision framework (Chinese + English)
/// - Windows: built-in WinRT Windows.Media.Ocr.OcrEngine
fn extract_image_ocr(path: &Path) -> String {
    let Ok(meta) = std::fs::metadata(path) else {
        return String::new();
    };
    if meta.len() > 8 * 1024 * 1024 {
        return String::new();
    }

    #[cfg(target_os = "macos")]
    {
        let script = r#"
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1 else { exit(0) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let image = NSImage(contentsOf: url),
      let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    exit(0)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .fast
req.recognitionLanguages = ["zh-Hans", "en-US"]
req.usesLanguageCorrection = true
let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
try? handler.perform([req])
if let obs = req.results {
    let lines = obs.compactMap { $0.topCandidates(1).first?.string }
    print(lines.joined(separator: "\n"))
}
"#;
        let helper_path = std::env::temp_dir().join("flashfind_macos_ocr.swift");
        if !helper_path.exists() {
            let _ = std::fs::write(&helper_path, script);
        }
        if let Ok(output) = Command::new("swift")
            .arg(&helper_path)
            .arg(path)
            .output()
        {
            if output.status.success() {
                return String::from_utf8_lossy(&output.stdout).into_owned();
            }
        }
        return String::new();
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ps = r#"
param([string]$ImgPath)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImgPath)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($engine -ne $null) {
  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  Write-Output $result.Text
}
"#;
        let helper_path = std::env::temp_dir().join("flashfind_win_ocr.ps1");
        if !helper_path.exists() {
            let _ = std::fs::write(&helper_path, ps);
        }
        if let Ok(output) = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&helper_path)
            .arg(path)
            .output()
        {
            if output.status.success() {
                return String::from_utf8_lossy(&output.stdout).into_owned();
            }
        }
        return String::new();
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Minimal Type0 PDF with a named vertical CMap, valid but unsupported by pdf-extract 0.7.
    fn vertical_pdf() -> String {
        use std::fmt::Write;
        let stream = "BT /F1 12 Tf <0041> Tj ET";
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>",
            "<< /Type /Font /Subtype /Type0 /BaseFont /Demo /Encoding /Identity-V /DescendantFonts [5 0 R] >>",
            "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Demo /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>",
            &format!("<< /Length {} >>\nstream\n{}\nendstream", stream.len(), stream),
        ];
        let mut pdf = String::from("%PDF-1.4\n");
        let mut offsets = String::new();
        for (i, body) in objects.iter().enumerate() {
            writeln!(offsets, "{:010} 00000 n ", pdf.len()).unwrap();
            writeln!(pdf, "{} 0 obj\n{}\nendobj", i + 1, body).unwrap();
        }
        let offset = pdf.len();
        write!(pdf, "xref\n0 7\n0000000000 65535 f \n{offsets}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n{offset}\n%%EOF\n").unwrap();
        pdf
    }

    #[test]
    fn unsupported_pdf_does_not_interrupt_indexing() {
        let dir = tempfile::tempdir().unwrap();
        let pdf = dir.path().join("vertical.pdf");
        std::fs::write(&pdf, vertical_pdf()).unwrap();
        assert_eq!(
            extract_file_content(&pdf, "pdf", false),
            (String::new(), false)
        );
        let text = dir.path().join("next.txt");
        std::fs::write(&text, "still indexed").unwrap();
        assert_eq!(extract_file_content(&text, "txt", false).0, "still indexed");
    }
}

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const MAX_ENTRIES: usize = 2000;
const MAX_BYTES: u64 = 1024 * 1024 * 1024;

// Keep each batch in a new, private-to-this-operation directory until all CRC checks pass.
struct Stage(PathBuf);

impl Drop for Stage {
    fn drop(&mut self) {
        if !self.0.as_os_str().is_empty() {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

// Reject ambiguous paths even on macOS because the receiving system may be Windows.
fn safe_name(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_uppercase();
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control)
        && !matches!(
            base.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !["COM", "LPT"].iter().any(|prefix| {
            base.strip_prefix(prefix)
                .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
        })
}

// Count actual bytes, including archives whose headers understate decompressed size.
fn copy_limited(input: impl Read, out: &mut impl io::Write, left: &mut u64) -> Result<(), String> {
    let bytes =
        io::copy(&mut input.take(*left + 1), out).map_err(|e| format!("读写 ZIP 失败：{e}"))?;
    *left = left
        .checked_sub(bytes)
        .ok_or("单个 ZIP 的文件总量不能超过 1 GiB")?;
    Ok(())
}

// Flatten only the selected files and keep both when two folders contain the same name.
pub(crate) fn pack(paths: &[String], output: &Path) -> Result<(), String> {
    let mut zip = ZipWriter::new(File::create_new(output).map_err(|e| e.to_string())?);
    let mut names = HashSet::new();
    let mut left = MAX_BYTES;
    for src in paths.iter().map(Path::new) {
        if !src.symlink_metadata().is_ok_and(|m| m.is_file()) {
            return Err("仅支持普通本地文件".into());
        }
        let mut file = File::open(src).map_err(|e| e.to_string())?;
        let name = src
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| safe_name(n))
            .ok_or("文件名不适合跨系统传输")?;
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or(name);
        let mut candidate = name.to_owned();
        let mut suffix = 1;
        while !names.insert(candidate.to_lowercase()) {
            suffix += 1;
            candidate = format!("{stem} ({suffix}){}", &name[stem.len()..]);
        }
        zip.start_file(candidate, SimpleFileOptions::default())
            .map_err(|e| e.to_string())?;
        copy_limited(&mut file, &mut zip, &mut left)?;
    }
    zip.finish()
        .map_err(|e| e.to_string())?
        .sync_all()
        .map_err(|e| e.to_string())
}

// Never follow archive links, merge directories into existing content, or unpack nested ZIPs.
fn unpack(source: &Path, output: &Path) -> Result<(), String> {
    if !source
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
        || !source
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= MAX_BYTES + 16 * 1024 * 1024)
    {
        return Err("请选择普通 ZIP，压缩包大小上限为 1040 MiB".into());
    }
    let file = File::open(source).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|e| format!("无法读取 ZIP：{e}"))?;
    if zip.is_empty() || zip.len() > MAX_ENTRIES {
        return Err("ZIP 需要包含 1–2000 个条目".into());
    }
    let mut left = MAX_BYTES;
    let mut seen = HashSet::new();
    for i in 0..zip.len() {
        let mut entry = zip
            .by_index(i)
            .map_err(|e| format!("无法读取 ZIP 条目，请检查加密或损坏：{e}"))?;
        let name = entry.name().strip_suffix('/').unwrap_or(entry.name());
        if entry.enclosed_name().is_none()
            || entry.is_symlink()
            || entry.encrypted()
            || name.split('/').count() > 32
            || !name.split('/').all(safe_name)
            || !seen.insert(name.to_lowercase())
        {
            return Err("ZIP 包含不支持的路径、链接、重复名称或加密条目".into());
        }
        let path = output.join(name);
        if entry.is_dir() {
            fs::create_dir_all(path).map_err(|e| e.to_string())?;
            continue;
        }
        if entry.size() > left {
            return Err("单个 ZIP 解压后不能超过 1 GiB".into());
        }
        fs::create_dir_all(path.parent().ok_or("ZIP 路径无效")?).map_err(|e| e.to_string())?;
        let mut out = File::create_new(path).map_err(|e| e.to_string())?;
        let before = left;
        copy_limited(&mut entry, &mut out, &mut left)?;
        if before - left != entry.size() {
            return Err("ZIP 条目长度不符".into());
        }
    }
    Ok(())
}

// Stage on the same volume so a completed file or folder can be published in one rename.
pub fn deliver(paths: &[String], root: &Path, extract: bool) -> Result<String, String> {
    if !root.is_dir() {
        return Err("导入目录不可用，请检查连接或重新选择".into());
    }
    if paths.is_empty() || paths.len() > MAX_ENTRIES || (extract && paths.len() != 1) {
        return Err("一次打包 1–2000 个文件，解压时逐个处理 ZIP".into());
    }
    let id = Uuid::new_v4().simple().to_string();
    let temp = root.join(format!(".at-hand-{id}.partial"));
    fs::create_dir(&temp).map_err(|e| format!("无法创建临时目录：{e}"))?;
    let mut stage = Stage(temp);
    let (source, name) = if extract {
        let archive = Path::new(&paths[0]);
        let stem = archive
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| safe_name(s))
            .ok_or("无效的压缩包名称")?;
        unpack(archive, &stage.0)?;
        (stage.0.clone(), format!("{stem}-{}", &id[..10]))
    } else {
        let file = stage.0.join("payload");
        pack(paths, &file)?;
        (
            file,
            format!(
                "At-Hand-{}-{}.zip",
                chrono::Local::now().format("%Y%m%d-%H%M%S"),
                &id[..10]
            ),
        )
    };
    let dest = root.join(name);
    if dest.symlink_metadata().is_ok() {
        return Err("目标已存在，请重试".into());
    }
    fs::rename(source, &dest).map_err(|e| format!("无法完成投递：{e}"))?;
    // The entire directory moved. Never clean up a newly reused staging path.
    if extract {
        stage.0.clear();
    }
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    // Only drop the unique directory created for this test.
    fn scratch() -> Stage {
        let root = std::env::temp_dir().join(Uuid::new_v4().to_string());
        fs::create_dir(&root).unwrap();
        Stage(root)
    }

    // Exercise the actual copy, pack and extract path, including duplicate basenames.
    #[test]
    fn roundtrip_and_repeat() {
        let root = scratch();
        let a = root.0.join("资料.bin");
        let b = root.0.join("sub/资料.bin");
        fs::create_dir(b.parent().unwrap()).unwrap();
        fs::write(&a, [0, 255]).unwrap();
        fs::write(&b, [3]).unwrap();
        let paths = [a, b].map(|p| p.to_string_lossy().into_owned());
        let archive = [deliver(&paths, &root.0, false).unwrap()];
        let one = deliver(&archive, &root.0, true).unwrap();
        let two = deliver(&archive, &root.0, true).unwrap();
        assert_ne!(one, two);
        assert_eq!(
            fs::read(Path::new(&one).join("资料.bin")).unwrap(),
            [0, 255]
        );
        assert_eq!(fs::read(Path::new(&two).join("资料 (2).bin")).unwrap(), [3]);
        assert_eq!(fs::read(&paths[0]).unwrap(), [0, 255]);
    }

    // Preserve nested folders while rejecting links and broken archives.
    #[test]
    fn nested_zip_and_links() {
        let root = scratch();
        let archive = root.0.join("test.ZIP");
        let paths = [archive.to_string_lossy().into_owned()];
        let mut zip = ZipWriter::new(File::create(&archive).unwrap());
        zip.start_file("A/B/file.txt", SimpleFileOptions::default())
            .unwrap();
        zip.finish().unwrap();
        let dest = deliver(&paths, &root.0, true).unwrap();
        assert!(Path::new(&dest).join("A/B/file.txt").is_file());
        let mut zip = ZipWriter::new(File::create(&archive).unwrap());
        zip.add_symlink("bad", "../target", SimpleFileOptions::default())
            .unwrap();
        zip.finish().unwrap();
        assert!(deliver(&paths, &root.0, true).is_err());
        fs::write(archive, b"broken").unwrap();
        assert!(deliver(&paths, &root.0, true).is_err());
        assert_eq!(fs::read_dir(&root.0).unwrap().count(), 2);
    }

    // Failure after a valid first entry must remove the whole partial batch.
    #[test]
    fn rejects_unsafe_archives_and_cleans_up() {
        let root = scratch();
        let archive = root.0.join("bad.zip");
        for name in [
            "../escape",
            "C:/escape",
            "sub/../escape",
            "file:ads",
            "CON.txt",
            "OK.TXT",
            "a\\b",
            "x. ",
        ] {
            let mut zip = ZipWriter::new(File::create(&archive).unwrap());
            for path in ["ok.txt", name] {
                zip.start_file(path, SimpleFileOptions::default()).unwrap();
            }
            zip.finish().unwrap();
            assert!(
                deliver(&[archive.to_string_lossy().into_owned()], &root.0, true).is_err(),
                "{name}"
            );
            assert_eq!(fs::read_dir(&root.0).unwrap().count(), 1);
        }
        assert!(deliver(&["missing".into()], &root.0, false).is_err());
        assert_eq!(fs::read_dir(&root.0).unwrap().count(), 1);
        assert!(copy_limited(&[1, 2][..], &mut io::sink(), &mut 1).is_err());
    }
}

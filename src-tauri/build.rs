fn main() {
    // Link Vision directly so a screenshot never launches the Swift interpreter.
    #[cfg(target_os = "macos")]
    {
        println!("cargo:rerun-if-changed=src/vision.m");
        println!("cargo:rerun-if-changed=src/companion_drop.m");
        cc::Build::new()
            .file("src/companion_drop.m")
            .file("src/vision.m")
            .flag("-fobjc-arc")
            .compile("shot_vision");
        for framework in [
            "Vision",
            "CoreGraphics",
            "Foundation",
            "AppKit",
            "ApplicationServices",
            "AVFoundation",
            "CoreMedia",
            "CoreVideo",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}

#import <Vision/Vision.h>
#include <string.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <CoreGraphics/CoreGraphics.h>

// Check screen recording access; only trigger the macOS permission prompt when requested.
bool shot_screen_access(bool request) {
    if (CGPreflightScreenCaptureAccess()) return true;
    return request ? CGRequestScreenCaptureAccess() : false;
}

// Read only the frontmost application's name and bundle id before showing the launcher.
char *desk_frontmost_app(void) {
    @autoreleasepool {
        NSRunningApplication *app = NSWorkspace.sharedWorkspace.frontmostApplication;
        if (!app) return NULL;
        NSString *bundle = app.bundleIdentifier ?: @"";
        if ([bundle isEqualToString:@"io.github.fanfanle.flashfind"]) return NULL;
        NSString *name = app.localizedName ?: @"";
        if (!name.length && !bundle.length) return NULL;
        NSString *combined = [NSString stringWithFormat:@"%@|%@", name, bundle];
        const char *utf8 = combined.UTF8String;
        return utf8 ? strdup(utf8) : NULL;
    }
}

// Keep the launcher and floating companion above active browsers and full-screen Spaces.
void desk_raise_window(void *ns_window, bool focus_app, bool all_spaces) {
    if (!ns_window) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSWindow *win = (__bridge NSWindow *)ns_window;
        [win setLevel:NSStatusWindowLevel];
        NSWindowCollectionBehavior behavior = NSWindowCollectionBehaviorFullScreenAuxiliary |
            (all_spaces ? NSWindowCollectionBehaviorCanJoinAllSpaces : NSWindowCollectionBehaviorMoveToActiveSpace);
        [win setCollectionBehavior:behavior];
        if (focus_app) {
            [[NSApplication sharedApplication] activateIgnoringOtherApps:YES];
            [win makeKeyAndOrderFront:nil];
        } else {
            [win orderFrontRegardless];
        }
    });
}

// Only the frontmost selection is requested. Do not read an entire field or prompt for access.
char *desk_selected_text(void) {
    @autoreleasepool {
        if (!AXIsProcessTrusted()) return NULL;
        AXUIElementRef system = AXUIElementCreateSystemWide();
        CFTypeRef focus = NULL, kind = NULL, text = NULL;
        AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute, &focus);
        CFRelease(system);
        if (!focus) return NULL;
        AXUIElementRef element = (AXUIElementRef)focus;
        AXUIElementCopyAttributeValue(element, kAXSubroleAttribute, &kind);
        if (!kind || !CFEqual(kind, kAXSecureTextFieldSubrole)) {
            AXUIElementCopyAttributeValue(element, kAXSelectedTextAttribute, &text);
        }
        if (kind) CFRelease(kind);
        CFRelease(focus);
        NSString *value = CFBridgingRelease(text);
        if (![value isKindOfClass:[NSString class]] || value.length > 16000) return NULL;
        const char *utf8 = value.UTF8String;
        return utf8 ? strdup(utf8) : NULL;
    }
}

// During a desktop drag the source becomes active before the first drag-enter event.
bool desk_primary_pressed(void) {
    @autoreleasepool { return ([NSEvent pressedMouseButtons] & 1) != 0; }
}

// Share the original file URLs with a drop target. Never request a move or a delete.
@interface DeskPocketSource : NSObject <NSDraggingSource>
@end
@implementation DeskPocketSource
- (NSDragOperation)draggingSession:(NSDraggingSession *)session
    sourceOperationMaskForDraggingContext:(NSDraggingContext)context {
    return NSDragOperationCopy;
}
@end

// Build one file URL per item so destinations receive real files, including mixed directories.
static NSArray<NSDraggingItem *> *desk_drag_items(const char *const *paths, size_t count, NSPoint local) {
    if (!paths || !count) return nil;
    NSMutableArray<NSDraggingItem *> *items = [NSMutableArray arrayWithCapacity:count];
    for (size_t i = 0; i < count; ++i) {
        NSString *name = paths[i] ? [NSString stringWithUTF8String:paths[i]] : nil;
        if (!name.isAbsolutePath) return nil;
        NSURL *url = [NSURL fileURLWithPath:name];
        NSDraggingItem *item = [[NSDraggingItem alloc] initWithPasteboardWriter:url];
        NSImage *icon = [NSWorkspace.sharedWorkspace iconForFile:name];
        CGFloat offset = MIN(i, 3) * 4;
        [item setDraggingFrame:NSMakeRect(local.x - 16 + offset, local.y - 16 - offset, 32, 32) contents:icon];
        [items addObject:item];
    }
    return items;
}

// The WebView has already crossed the drag threshold. AppKit owns the rest of the gesture.
bool desk_drag_files(void *ns_window, const char *const *paths, size_t count) {
    @autoreleasepool {
        NSWindow *window = (__bridge NSWindow *)ns_window;
        NSView *view = window.contentView;
        if (!view || !desk_primary_pressed()) return false;
        static DeskPocketSource *source;
        if (!source) source = [DeskPocketSource new];
        NSPoint point = window.mouseLocationOutsideOfEventStream;
        NSPoint local = [view convertPoint:point fromView:nil];
        // The IPC callback can arrive after NSApp.currentEvent has changed.
        NSEvent *drag = [NSEvent mouseEventWithType:NSEventTypeLeftMouseDragged
            location:point modifierFlags:NSEvent.modifierFlags
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
            context:nil eventNumber:0 clickCount:1 pressure:1];
        NSArray<NSDraggingItem *> *items = desk_drag_items(paths, count, local);
        if (!drag || !items.count || !desk_primary_pressed()) return false;
        return [view beginDraggingSessionWithItems:items event:drag source:source] != nil;
    }
}

// Read only the change counter so paused clipboard contents are never fetched.
long desk_change_count(void) {
    @autoreleasepool { return [NSPasteboard generalPasteboard].changeCount; }
}

// Paste only on an explicit queue shortcut and never prompt for accessibility access.
bool desk_paste(bool checkOnly) {
    if (!AXIsProcessTrusted()) return false;
    if (checkOnly) return true;
    CGEventRef down = CGEventCreateKeyboardEvent(NULL, 9, true);
    CGEventRef up = CGEventCreateKeyboardEvent(NULL, 9, false);
    if (down && up) {
        CGEventSetFlags(down, kCGEventFlagMaskCommand);
        CGEventSetFlags(up, kCGEventFlagMaskCommand);
        CGEventPost(kCGHIDEventTap, down);
        CGEventPost(kCGHIDEventTap, up);
    }
    bool sent = down && up;
    if (down) CFRelease(down);
    if (up) CFRelease(up);
    return sent;
}

// The image borrows the validated RGBA buffer only for the synchronous request.
char *shot_vision_read(const uint8_t *pixels, uint32_t width, uint32_t height) {
    @autoreleasepool {
        CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
        CGDataProviderRef data = CGDataProviderCreateWithData(NULL, pixels, (size_t)width * height * 4, NULL);
        CGImageRef image = CGImageCreate(width, height, 8, 32, width * 4, rgb,
            kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big, data, NULL, false, kCGRenderingIntentDefault);
        CGDataProviderRelease(data);
        CGColorSpaceRelease(rgb);
        if (!image) return NULL;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image options:@{}];
        CGImageRelease(image);
        VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
        request.usesLanguageCorrection = NO; // Avoid dictionary substitutions in URLs.
        // Rust's final Intel link omits the compiler runtime helper used by @available.
        NSOperatingSystemVersion minimum = {11, 0, 0};
        if ([[NSProcessInfo processInfo] isOperatingSystemAtLeastVersion:minimum]) {
            request.recognitionLanguages = @[@"zh-Hans", @"en-US"];
        }
        if (![handler performRequests:@[request] error:NULL]) return NULL;
        NSMutableArray *lines = [NSMutableArray array];
        for (VNRecognizedTextObservation *line in request.results) {
            NSString *text = [line topCandidates:1].firstObject.string;
            CGRect rect = line.boundingBox;
            if (text.length) [lines addObject:@{@"text":text, @"x":@(rect.origin.x), @"y":@(1 - CGRectGetMaxY(rect)), @"w":@(rect.size.width), @"h":@(rect.size.height)}];
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:lines options:0 error:NULL];
        return json ? strdup([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String) : NULL;
    }
}

// Capture a logical display rect directly into an RGBA8888 buffer for smooth macOS screen recording.
bool record_capture_rect(
    double x,
    double y,
    double w,
    double h,
    uint32_t out_w,
    uint32_t out_h,
    uint8_t *out_rgba
) {
    if (!out_rgba || out_w == 0 || out_h == 0 || w <= 0 || h <= 0) return false;
    @autoreleasepool {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        CGImageRef image = CGWindowListCreateImage(
            CGRectMake(x, y, w, h),
            kCGWindowListOptionOnScreenOnly,
            kCGNullWindowID,
            kCGWindowImageBoundsIgnoreFraming
        );
#pragma clang diagnostic pop
        if (!image) return false;
        CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
        CGContextRef ctx = CGBitmapContextCreate(
            out_rgba,
            out_w,
            out_h,
            8,
            (size_t)out_w * 4,
            rgb,
            kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big
        );
        CGColorSpaceRelease(rgb);
        if (!ctx) {
            CGImageRelease(image);
            return false;
        }
        CGContextSetInterpolationQuality(ctx, kCGInterpolationMedium);
        CGContextDrawImage(ctx, CGRectMake(0, 0, out_w, out_h), image);
        CGContextRelease(ctx);
        CGImageRelease(image);
        return true;
    }
}

// Read global top-left logical cursor coordinates and pressed mouse button bitmask.
void record_cursor_state(double *out_x, double *out_y, uint32_t *out_buttons) {
    @autoreleasepool {
        CGEventRef ev = CGEventCreate(NULL);
        if (ev) {
            CGPoint pt = CGEventGetLocation(ev);
            if (out_x) *out_x = pt.x;
            if (out_y) *out_y = pt.y;
            CFRelease(ev);
        }
        if (out_buttons) *out_buttons = (uint32_t)[NSEvent pressedMouseButtons];
    }
}

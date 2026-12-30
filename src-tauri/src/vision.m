#import <Vision/Vision.h>
#include <dlfcn.h>
#include <string.h>
#include <unistd.h>
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>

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
        request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        request.usesLanguageCorrection = NO; // Avoid dictionary substitutions in URLs.
        // Rust's final Intel link omits the compiler runtime helper used by @available.
        NSOperatingSystemVersion minimum = {11, 0, 0};
        if ([[NSProcessInfo processInfo] isOperatingSystemAtLeastVersion:minimum]) {
            request.recognitionLanguages = @[@"zh-Hans", @"zh-Hant", @"en-US"];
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

// Return the macOS CGWindowID for a live NSWindow* so ScreenCaptureKit can exclude overlays.
uint32_t desk_window_number(void *ns_window) {
    if (!ns_window) return 0;
    __block uint32_t wid = 0;
    void (^readId)(void) = ^{
        NSWindow *win = (__bridge NSWindow *)ns_window;
        NSInteger num = [win windowNumber];
        if (num > 0) wid = (uint32_t)num;
    };
    if ([NSThread isMainThread]) {
        readId();
    } else {
        dispatch_sync(dispatch_get_main_queue(), readId);
    }
    return wid;
}

static void record_set_error(char **out_error, NSString *msg) {
    if (!out_error || !msg.length) return;
    const char *utf8 = msg.UTF8String;
    if (utf8) *out_error = strdup(utf8);
}

// Informal protocols matching ScreenCaptureKit (macOS 12.3+) so we can load it via dlopen
// without hard-linking newer frameworks or emitting @available helpers missing on Intel Rust links.
@protocol DeskSCRunningApp <NSObject>
@property (readonly) pid_t processID;
@end

@protocol DeskSCWindow <NSObject>
@property (readonly) CGWindowID windowID;
@property (readonly, nullable) NSString *title;
@property (readonly, nullable) id<DeskSCRunningApp> owningApplication;
@end

@protocol DeskSCDisplay <NSObject>
@property (readonly) CGDirectDisplayID displayID;
@property (readonly) NSInteger width;
@property (readonly) NSInteger height;
@property (readonly) CGRect frame;
@end

@protocol DeskSCContent <NSObject>
@property (readonly) NSArray<id<DeskSCDisplay>> *displays;
@property (readonly) NSArray<id<DeskSCWindow>> *windows;
@end

@protocol DeskSCShareableContentClass <NSObject>
+ (void)getShareableContentExcludingDesktopWindows:(BOOL)excludeDesktopWindows
                               onScreenWindowsOnly:(BOOL)onScreenWindowsOnly
                                 completionHandler:(void (^)(id<DeskSCContent> _Nullable, NSError * _Nullable))completionHandler;
@end

@protocol DeskSCContentFilter <NSObject>
- (instancetype)initWithDisplay:(id<DeskSCDisplay>)display excludingWindows:(NSArray<id<DeskSCWindow>> *)excluded;
@end

@protocol DeskSCStreamConfig <NSObject>
@property (nonatomic, assign) size_t width;
@property (nonatomic, assign) size_t height;
@property (nonatomic, assign) CMTime minimumFrameInterval;
@property (nonatomic, assign) OSType pixelFormat;
@property (nonatomic, assign) BOOL scalesToFit;
@property (nonatomic, assign) BOOL showsCursor;
@property (nonatomic, assign) CGRect sourceRect;
@property (nonatomic, assign) NSInteger queueDepth;
@property (nonatomic, assign) CFStringRef colorSpaceName;
@end

@protocol DeskSCStream <NSObject>
- (instancetype)initWithFilter:(id)contentFilter configuration:(id)streamConfig delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(NSInteger)type sampleHandlerQueue:(dispatch_queue_t)sampleHandlerQueue error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError * _Nullable error))completionHandler;
- (void)stopCaptureWithCompletionHandler:(void (^)(NSError * _Nullable error))completionHandler;
@end

typedef CGImageRef (*DeskLegacyWindowImageFn)(CGRect, CGWindowListOption, CGWindowID, CGWindowImageOption);

@interface DeskRecordStream : NSObject
@property (nonatomic, strong) NSLock *lock;
@property (nonatomic, strong, nullable) id<DeskSCStream> stream;
@property (nonatomic, strong, nullable) dispatch_queue_t sampleQueue;
@property (nonatomic, strong, nullable) NSString *statusKey;
@property (nonatomic, strong, nullable) NSString *streamError;
@property (nonatomic, assign) uint32_t outW;
@property (nonatomic, assign) uint32_t outH;
@property (nonatomic, assign) uint8_t *rgbaBuf;
@property (nonatomic, assign) uint8_t *scratchBuf;
@property (nonatomic, assign) uint64_t seq;
@property (nonatomic, assign) BOOL stopped;
@property (nonatomic, assign) BOOL legacyMode;
@property (nonatomic, assign) CGRect legacyRect;
@end

@implementation DeskRecordStream

- (instancetype)initWithWidth:(uint32_t)outW height:(uint32_t)outH {
    self = [super init];
    if (self) {
        _lock = [NSLock new];
        _outW = outW;
        _outH = outH;
        size_t bytes = (size_t)outW * (size_t)outH * 4;
        _rgbaBuf = (uint8_t *)calloc(1, bytes);
        _scratchBuf = (uint8_t *)calloc(1, bytes);
        NSString *key = @"SCStreamUpdateFrameStatus";
        NSString *const *sym = (NSString *const *)dlsym(RTLD_DEFAULT, "SCStreamFrameInfoStatus");
        if (sym && *sym) key = *sym;
        _statusKey = key;
    }
    return self;
}

- (void)dealloc {
    if (_rgbaBuf) free(_rgbaBuf);
    if (_scratchBuf) free(_scratchBuf);
}

- (void)stream:(id)stream didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer ofType:(NSInteger)type {
    (void)stream;
    if (type != 0 || !sampleBuffer) return; // SCStreamOutputTypeScreen == 0
    @autoreleasepool {
        CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, false);
        if (attachments && CFArrayGetCount(attachments) > 0) {
            NSDictionary *dict = (__bridge NSDictionary *)CFArrayGetValueAtIndex(attachments, 0);
            NSNumber *status = dict[self.statusKey];
            // Only copy complete screen frames; skip idle/blank/suspended frames.
            if (status && status.integerValue != 0) return;
        }
        CVImageBufferRef pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer);
        if (!pixelBuffer) return;
        if (CVPixelBufferLockBaseAddress(pixelBuffer, kCVPixelBufferLock_ReadOnly) != kCVReturnSuccess) {
            return;
        }
        size_t bw = CVPixelBufferGetWidth(pixelBuffer);
        size_t bh = CVPixelBufferGetHeight(pixelBuffer);
        size_t bpr = CVPixelBufferGetBytesPerRow(pixelBuffer);
        const uint8_t *base = (const uint8_t *)CVPixelBufferGetBaseAddress(pixelBuffer);
        BOOL copied = NO;
        if (base && bw > 0 && bh > 0 && self.scratchBuf) {
            if (bw == self.outW && bh == self.outH) {
                for (size_t row = 0; row < bh; ++row) {
                    const uint8_t *src = base + row * bpr;
                    uint8_t *dst = self.scratchBuf + row * ((size_t)self.outW * 4);
                    for (size_t col = 0; col < bw; ++col) {
                        dst[col * 4 + 0] = src[col * 4 + 2];
                        dst[col * 4 + 1] = src[col * 4 + 1];
                        dst[col * 4 + 2] = src[col * 4 + 0];
                        dst[col * 4 + 3] = 255;
                    }
                }
                copied = YES;
            } else {
                CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
                CGDataProviderRef provider = CGDataProviderCreateWithData(NULL, base, bpr * bh, NULL);
                CGImageRef img = provider
                    ? CGImageCreate(bw, bh, 8, 32, bpr, rgb,
                        kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Little,
                        provider, NULL, false, kCGRenderingIntentDefault)
                    : NULL;
                if (img) {
                    CGContextRef ctx = CGBitmapContextCreate(
                        self.scratchBuf,
                        self.outW,
                        self.outH,
                        8,
                        (size_t)self.outW * 4,
                        rgb,
                        kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big
                    );
                    if (ctx) {
                        CGContextSetInterpolationQuality(ctx, kCGInterpolationMedium);
                        CGContextDrawImage(ctx, CGRectMake(0, 0, self.outW, self.outH), img);
                        CGContextRelease(ctx);
                        copied = YES;
                    }
                    CGImageRelease(img);
                }
                if (provider) CGDataProviderRelease(provider);
                CGColorSpaceRelease(rgb);
            }
        }
        CVPixelBufferUnlockBaseAddress(pixelBuffer, kCVPixelBufferLock_ReadOnly);
        if (copied) {
            [self.lock lock];
            if (!self.stopped && self.rgbaBuf) {
                memcpy(self.rgbaBuf, self.scratchBuf, (size_t)self.outW * (size_t)self.outH * 4);
                self.seq += 1;
            }
            [self.lock unlock];
        }
    }
}

- (void)stream:(id)stream didStopWithError:(NSError *)error {
    (void)stream;
    if (!error) return;
    [self.lock lock];
    if (!self.stopped && !self.streamError) {
        self.streamError = error.localizedDescription ?: @"录屏流意外中断";
    }
    [self.lock unlock];
}

@end

// Start ScreenCaptureKit capture (macOS 12.3+) with dynamic legacy fallback on macOS 10.15-12.2.
void *record_stream_start(
    double mon_x,
    double mon_y,
    double mon_w,
    double mon_h,
    double rel_x,
    double rel_y,
    double rel_w,
    double rel_h,
    uint32_t out_w,
    uint32_t out_h,
    uint32_t fps,
    const uint32_t *excluded_window_ids,
    size_t excluded_count,
    char **out_error
) {
    if (out_w == 0 || out_h == 0 || rel_w <= 0 || rel_h <= 0) {
        record_set_error(out_error, @"录屏区域尺寸无效");
        return NULL;
    }
    @autoreleasepool {
        DeskRecordStream *rec = [[DeskRecordStream alloc] initWithWidth:out_w height:out_h];
        if (!rec.rgbaBuf || !rec.scratchBuf) {
            record_set_error(out_error, @"无法分配录屏帧缓存");
            return NULL;
        }

        NSOperatingSystemVersion sckMin = {12, 3, 0};
        BOOL canUseSCK = [[NSProcessInfo processInfo] isOperatingSystemAtLeastVersion:sckMin];
        if (canUseSCK) {
            static void *sckHandle = NULL;
            static dispatch_once_t once;
            dispatch_once(&once, ^{
                sckHandle = dlopen("/System/Library/Frameworks/ScreenCaptureKit.framework/ScreenCaptureKit", RTLD_LAZY);
            });
            Class contentCls = NSClassFromString(@"SCShareableContent");
            Class filterCls = NSClassFromString(@"SCContentFilter");
            Class configCls = NSClassFromString(@"SCStreamConfiguration");
            Class streamCls = NSClassFromString(@"SCStream");
            if (sckHandle && contentCls && filterCls && configCls && streamCls) {
                dispatch_semaphore_t contentSem = dispatch_semaphore_create(0);
                __block id<DeskSCContent> shareable = nil;
                __block NSError *contentErr = nil;
                [(Class<DeskSCShareableContentClass>)contentCls
                    getShareableContentExcludingDesktopWindows:NO
                                           onScreenWindowsOnly:YES
                                             completionHandler:^(id<DeskSCContent> content, NSError *error) {
                                                 shareable = content;
                                                 contentErr = error;
                                                 dispatch_semaphore_signal(contentSem);
                                             }];
                if (dispatch_semaphore_wait(contentSem, dispatch_time(DISPATCH_TIME_NOW, 6 * NSEC_PER_SEC)) != 0) {
                    record_set_error(out_error, @"获取屏幕列表超时，请重试");
                    return NULL;
                }
                if (contentErr || !shareable.displays.count) {
                    NSString *detail = contentErr.localizedDescription ?: @"未找到可录制的显示器";
                    record_set_error(out_error, detail);
                    return NULL;
                }

                // Match the display containing the center of the selected monitor.
                CGPoint targetCenter = CGPointMake(mon_x + mon_w * 0.5, mon_y + mon_h * 0.5);
                id<DeskSCDisplay> targetDisplay = nil;
                double bestDist = 1e18;
                for (id<DeskSCDisplay> d in shareable.displays) {
                    CGRect f = d.frame;
                    if (CGRectContainsPoint(f, targetCenter)) {
                        targetDisplay = d;
                        break;
                    }
                    double dx = f.origin.x - mon_x;
                    double dy = f.origin.y - mon_y;
                    double dist = dx * dx + dy * dy;
                    if (dist < bestDist) {
                        bestDist = dist;
                        targetDisplay = d;
                    }
                }
                if (!targetDisplay) targetDisplay = shareable.displays.firstObject;

                // Exclude our own overlay windows (control bar, dashed frame, picker) from the stream.
                pid_t selfPid = getpid();
                NSMutableArray<id<DeskSCWindow>> *excluded = [NSMutableArray array];
                for (id<DeskSCWindow> w in shareable.windows) {
                    BOOL hide = NO;
                    CGWindowID wid = w.windowID;
                    for (size_t i = 0; i < excluded_count; ++i) {
                        if (excluded_window_ids && excluded_window_ids[i] != 0 && excluded_window_ids[i] == wid) {
                            hide = YES;
                            break;
                        }
                    }
                    if (!hide && w.owningApplication.processID == selfPid) {
                        NSString *title = w.title ?: @"";
                        if ([title isEqualToString:@"手边录屏控制条"] ||
                            [title isEqualToString:@"录屏区域框"] ||
                            [title isEqualToString:@"选择录屏区域"]) {
                            hide = YES;
                        }
                    }
                    if (hide) [excluded addObject:w];
                }

                id filter = [(id<DeskSCContentFilter>)[filterCls alloc] initWithDisplay:targetDisplay excludingWindows:excluded];
                id<DeskSCStreamConfig> cfg = (id<DeskSCStreamConfig>)[configCls new];
                double dispW = (double)targetDisplay.width;
                double dispH = (double)targetDisplay.height;
                double sx = fmax(0.0, fmin(rel_x, fmax(0.0, dispW - 2.0)));
                double sy = fmax(0.0, fmin(rel_y, fmax(0.0, dispH - 2.0)));
                double sw = fmax(2.0, fmin(rel_w, dispW - sx));
                double sh = fmax(2.0, fmin(rel_h, dispH - sy));
                cfg.sourceRect = CGRectMake(sx, sy, sw, sh);
                cfg.width = out_w;
                cfg.height = out_h;
                cfg.pixelFormat = kCVPixelFormatType_32BGRA;
                cfg.colorSpaceName = kCGColorSpaceSRGB;
                cfg.showsCursor = NO;
                cfg.scalesToFit = YES;
                cfg.queueDepth = 3;
                cfg.minimumFrameInterval = CMTimeMake(1, (int32_t)(fps > 0 ? fps : 15));

                id<DeskSCStream> stream = [(id<DeskSCStream>)[streamCls alloc]
                    initWithFilter:filter
                     configuration:cfg
                          delegate:rec];
                dispatch_queue_t q = dispatch_queue_create("io.github.fanfanle.flashfind.record", DISPATCH_QUEUE_SERIAL);
                NSError *addErr = nil;
                if (![stream addStreamOutput:rec type:0 sampleHandlerQueue:q error:&addErr]) {
                    record_set_error(out_error, addErr.localizedDescription ?: @"无法绑定屏幕采集输出");
                    return NULL;
                }
                rec.stream = stream;
                rec.sampleQueue = q;

                dispatch_semaphore_t startSem = dispatch_semaphore_create(0);
                __block NSError *startErr = nil;
                [stream startCaptureWithCompletionHandler:^(NSError *error) {
                    startErr = error;
                    dispatch_semaphore_signal(startSem);
                }];
                if (dispatch_semaphore_wait(startSem, dispatch_time(DISPATCH_TIME_NOW, 6 * NSEC_PER_SEC)) != 0) {
                    record_set_error(out_error, @"启动屏幕采集超时");
                    return NULL;
                }
                if (startErr) {
                    record_set_error(out_error, startErr.localizedDescription ?: @"启动屏幕采集失败");
                    return NULL;
                }
                return (__bridge_retained void *)rec;
            }
        }

        // Fallback for macOS 10.15 - 12.2 where ScreenCaptureKit is unavailable.
        rec.legacyMode = YES;
        rec.legacyRect = CGRectMake(mon_x + rel_x, mon_y + rel_y, rel_w, rel_h);
        return (__bridge_retained void *)rec;
    }
}

// Copy newest RGBA8888 frame (1 = new frame, 0 = no update yet, -1 = stream error).
int record_stream_copy_latest(void *handle, uint64_t *in_out_seq, uint8_t *out_rgba, char **out_error) {
    if (!handle || !out_rgba || !in_out_seq) return -1;
    DeskRecordStream *rec = (__bridge DeskRecordStream *)handle;
    if (rec.legacyMode) {
        @autoreleasepool {
            DeskLegacyWindowImageFn fn = (DeskLegacyWindowImageFn)dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
            if (!fn) {
                record_set_error(out_error, @"当前系统不支持屏幕采集");
                return -1;
            }
            CGImageRef image = fn(
                rec.legacyRect,
                kCGWindowListOptionOnScreenOnly,
                kCGNullWindowID,
                kCGWindowImageBoundsIgnoreFraming
            );
            if (!image) return 0;
            CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB();
            CGContextRef ctx = CGBitmapContextCreate(
                out_rgba,
                rec.outW,
                rec.outH,
                8,
                (size_t)rec.outW * 4,
                rgb,
                kCGImageAlphaNoneSkipLast | kCGBitmapByteOrder32Big
            );
            CGColorSpaceRelease(rgb);
            if (!ctx) {
                CGImageRelease(image);
                return 0;
            }
            CGContextSetInterpolationQuality(ctx, kCGInterpolationMedium);
            CGContextDrawImage(ctx, CGRectMake(0, 0, rec.outW, rec.outH), image);
            CGContextRelease(ctx);
            CGImageRelease(image);
            *in_out_seq += 1;
            return 1;
        }
    }

    int result = 0;
    [rec.lock lock];
    if (rec.streamError) {
        record_set_error(out_error, rec.streamError);
        result = -1;
    } else if (rec.seq > *in_out_seq && rec.rgbaBuf) {
        memcpy(out_rgba, rec.rgbaBuf, (size_t)rec.outW * (size_t)rec.outH * 4);
        *in_out_seq = rec.seq;
        result = 1;
    }
    [rec.lock unlock];
    return result;
}

void record_stream_stop(void *handle) {
    if (!handle) return;
    @autoreleasepool {
        DeskRecordStream *rec = (__bridge_transfer DeskRecordStream *)handle;
        [rec.lock lock];
        rec.stopped = YES;
        id<DeskSCStream> stream = rec.stream;
        rec.stream = nil;
        [rec.lock unlock];
        if (stream) {
            dispatch_semaphore_t sem = dispatch_semaphore_create(0);
            [stream stopCaptureWithCompletionHandler:^(NSError *error) {
                (void)error;
                dispatch_semaphore_signal(sem);
            }];
            dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC));
        }
    }
}

// Native macOS hardware-accelerated H.264 MP4 writer (AVFoundation / VideoToolbox).
// Works across macOS 10.15+ without depending on WKWebView WebCodecs availability.
@interface DeskMp4Writer : NSObject
@property (nonatomic, strong) AVAssetWriter *writer;
@property (nonatomic, strong) AVAssetWriterInput *input;
@property (nonatomic, strong) AVAssetWriterInputPixelBufferAdaptor *adaptor;
@property (nonatomic, assign) uint32_t width;
@property (nonatomic, assign) uint32_t height;
@property (nonatomic, assign) uint32_t fps;
@property (nonatomic, assign) uint32_t frameCount;
@property (nonatomic, assign) BOOL sessionStarted;
@property (nonatomic, assign) int64_t firstPtsMs;
@property (nonatomic, assign) int64_t lastPtsMs;
@end

@implementation DeskMp4Writer
@end

void *record_mp4_start(const char *path, uint32_t width, uint32_t height, uint32_t fps, char **out_error) {
    if (!path || width == 0 || height == 0) {
        record_set_error(out_error, @"MP4 编码参数无效");
        return NULL;
    }
    @autoreleasepool {
        NSString *nsPath = [NSString stringWithUTF8String:path];
        if (!nsPath.length) {
            record_set_error(out_error, @"MP4 输出路径无效");
            return NULL;
        }
        [[NSFileManager defaultManager] removeItemAtPath:nsPath error:nil];
        NSURL *url = [NSURL fileURLWithPath:nsPath];
        NSError *error = nil;
        AVAssetWriter *writer = [AVAssetWriter assetWriterWithURL:url fileType:AVFileTypeMPEG4 error:&error];
        if (!writer || error) {
            record_set_error(out_error, error.localizedDescription ?: @"无法创建 MP4 写入器");
            return NULL;
        }
        writer.shouldOptimizeForNetworkUse = YES;

        uint32_t safeFps = fps > 0 ? fps : 15;
        uint64_t bitrate = (uint64_t)width * (uint64_t)height * 4;
        if (bitrate < 1500000) bitrate = 1500000;
        if (bitrate > 8000000) bitrate = 8000000;

        NSDictionary *compression = @{
            AVVideoAverageBitRateKey: @(bitrate),
            AVVideoExpectedSourceFrameRateKey: @(safeFps),
            AVVideoMaxKeyFrameIntervalKey: @(safeFps * 2),
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        };
        NSDictionary *settings = @{
            AVVideoCodecKey: AVVideoCodecTypeH264,
            AVVideoWidthKey: @(width),
            AVVideoHeightKey: @(height),
            AVVideoCompressionPropertiesKey: compression,
        };
        AVAssetWriterInput *input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings];
        input.expectsMediaDataInRealTime = YES;
        if (![writer canAddInput:input]) {
            record_set_error(out_error, @"系统不支持当前分辨率的 H.264 编码");
            return NULL;
        }
        NSDictionary *pixelAttrs = @{
            (NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA),
            (NSString *)kCVPixelBufferWidthKey: @(width),
            (NSString *)kCVPixelBufferHeightKey: @(height),
        };
        AVAssetWriterInputPixelBufferAdaptor *adaptor =
            [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:input
                                                                             sourcePixelBufferAttributes:pixelAttrs];
        [writer addInput:input];
        if (![writer startWriting]) {
            record_set_error(out_error, writer.error.localizedDescription ?: @"无法启动 MP4 编码");
            return NULL;
        }
        DeskMp4Writer *rec = [DeskMp4Writer new];
        rec.writer = writer;
        rec.input = input;
        rec.adaptor = adaptor;
        rec.width = width;
        rec.height = height;
        rec.fps = safeFps;
        rec.frameCount = 0;
        rec.sessionStarted = NO;
        rec.firstPtsMs = 0;
        rec.lastPtsMs = 0;
        return (__bridge_retained void *)rec;
    }
}

bool record_mp4_append(void *handle, const uint8_t *rgba, uint64_t timestamp_ms, char **out_error) {
    if (!handle || !rgba) return false;
    @autoreleasepool {
        DeskMp4Writer *rec = (__bridge DeskMp4Writer *)handle;
        if (rec.writer.status == AVAssetWriterStatusFailed) {
            record_set_error(out_error, rec.writer.error.localizedDescription ?: @"MP4 写入失败");
            return false;
        }
        int64_t ptsMs = 0;
        if (!rec.sessionStarted) {
            rec.sessionStarted = YES;
            rec.firstPtsMs = (int64_t)timestamp_ms;
            rec.lastPtsMs = 0;
            ptsMs = 0;
            [rec.writer startSessionAtSourceTime:CMTimeMake(0, 1000)];
        } else {
            ptsMs = (int64_t)timestamp_ms - rec.firstPtsMs;
            if (ptsMs <= rec.lastPtsMs) ptsMs = rec.lastPtsMs + 1;
        }

        // Wait briefly if the hardware encoder queue is momentarily full.
        for (int attempt = 0; attempt < 16 && !rec.input.isReadyForMoreMediaData; ++attempt) {
            usleep(5000);
        }
        if (!rec.input.isReadyForMoreMediaData) {
            return true;
        }

        CVPixelBufferRef pb = NULL;
        CVPixelBufferPoolRef pool = rec.adaptor.pixelBufferPool;
        CVReturn status = pool
            ? CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &pb)
            : CVPixelBufferCreate(kCFAllocatorDefault, rec.width, rec.height, kCVPixelFormatType_32BGRA, NULL, &pb);
        if (status != kCVReturnSuccess || !pb) {
            record_set_error(out_error, @"无法创建视频帧缓冲");
            return false;
        }
        if (CVPixelBufferLockBaseAddress(pb, 0) != kCVReturnSuccess) {
            CVPixelBufferRelease(pb);
            record_set_error(out_error, @"无法锁定视频帧缓冲");
            return false;
        }
        uint8_t *dstBase = (uint8_t *)CVPixelBufferGetBaseAddress(pb);
        size_t dstBpr = CVPixelBufferGetBytesPerRow(pb);
        size_t w = rec.width;
        size_t h = rec.height;
        for (size_t row = 0; row < h; ++row) {
            const uint8_t *src = rgba + row * (w * 4);
            uint8_t *dst = dstBase + row * dstBpr;
            for (size_t col = 0; col < w; ++col) {
                dst[col * 4 + 0] = src[col * 4 + 2];
                dst[col * 4 + 1] = src[col * 4 + 1];
                dst[col * 4 + 2] = src[col * 4 + 0];
                dst[col * 4 + 3] = 255;
            }
        }
        CVPixelBufferUnlockBaseAddress(pb, 0);

        BOOL ok = [rec.adaptor appendPixelBuffer:pb withPresentationTime:CMTimeMake(ptsMs, 1000)];
        CVPixelBufferRelease(pb);
        if (!ok) {
            record_set_error(out_error, rec.writer.error.localizedDescription ?: @"写入视频帧失败");
            return false;
        }
        rec.lastPtsMs = ptsMs;
        rec.frameCount += 1;
        return true;
    }
}

bool record_mp4_finish(void *handle, char **out_error) {
    if (!handle) return false;
    @autoreleasepool {
        DeskMp4Writer *rec = (__bridge_transfer DeskMp4Writer *)handle;
        if (!rec.sessionStarted || rec.frameCount == 0) {
            [rec.writer cancelWriting];
            record_set_error(out_error, @"未采集到有效画面，请重试");
            return false;
        }
        [rec.input markAsFinished];
        int64_t endMs = rec.lastPtsMs + (int64_t)(1000 / (rec.fps > 0 ? rec.fps : 15));
        [rec.writer endSessionAtSourceTime:CMTimeMake(endMs, 1000)];
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [rec.writer finishWritingWithCompletionHandler:^{
            dispatch_semaphore_signal(sem);
        }];
        if (dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 15 * NSEC_PER_SEC)) != 0) {
            [rec.writer cancelWriting];
            record_set_error(out_error, @"封装 MP4 超时，请重试");
            return false;
        }
        if (rec.writer.status != AVAssetWriterStatusCompleted) {
            record_set_error(out_error, rec.writer.error.localizedDescription ?: @"封装 MP4 失败");
            return false;
        }
        return true;
    }
}

void record_mp4_abort(void *handle) {
    if (!handle) return;
    @autoreleasepool {
        DeskMp4Writer *rec = (__bridge_transfer DeskMp4Writer *)handle;
        [rec.writer cancelWriting];
    }
}

// Read global top-left logical cursor coordinates and pressed mouse button bitmask (thread-safe).
void record_cursor_state(double *out_x, double *out_y, uint32_t *out_buttons) {
    @autoreleasepool {
        CGEventRef ev = CGEventCreate(NULL);
        if (ev) {
            CGPoint pt = CGEventGetLocation(ev);
            if (out_x) *out_x = pt.x;
            if (out_y) *out_y = pt.y;
            CFRelease(ev);
        }
        if (out_buttons) {
            uint32_t mask = 0;
            if (CGEventSourceButtonState(kCGEventSourceStateCombinedSessionState, kCGMouseButtonLeft)) mask |= 1;
            if (CGEventSourceButtonState(kCGEventSourceStateCombinedSessionState, kCGMouseButtonRight)) mask |= 2;
            *out_buttons = mask;
        }
    }
}

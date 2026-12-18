#import <AppKit/AppKit.h>

// Only the companion owns this surface. Do not activate the app or monitor the desktop.
typedef void (*CompanionDrag)(bool);
typedef void (*CompanionFiles)(const char *const *, size_t);
typedef void (*CompanionPointer)(double, double);

@interface HandDropSurface : NSView <NSDraggingDestination>
@property(nonatomic) CompanionDrag drag;
@property(nonatomic) CompanionFiles files;
@property(nonatomic) CompanionPointer pointer;
@property(nonatomic) BOOL receiving;
@end

@implementation HandDropSurface
- (BOOL)isFlipped { return YES; }

// Leave clicks, the pet's own drag and context menus with the WebView. AppKit
// chooses a single registered destination for a drag, so Wry remains a fallback.
- (NSView *)hitTest:(NSPoint)point {
    if (!self.receiving && !(NSEvent.pressedMouseButtons & 1)) return nil;
    NSEvent *event = NSApp.currentEvent;
    if (event.window == self.window && event.type == NSEventTypeLeftMouseDown) return nil;
    return [super hitTest:point];
}

- (void)track:(NSEvent *)event {
    if (self.receiving || NSEvent.pressedMouseButtons) return;
    NSPoint p = [self convertPoint:event.locationInWindow fromView:nil];
    self.pointer(p.x, p.y);
}
- (void)mouseEntered:(NSEvent *)event { [self track:event]; }
- (void)mouseMoved:(NSEvent *)event { [self track:event]; }
- (void)mouseExited:(NSEvent *)event { self.pointer(-1, -1); }

- (void)indicate:(BOOL)active {
    if (self.receiving == active) return;
    self.receiving = active;
    self.drag(active);
}

- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender {
    // Dragging a pocket item out of this app must not catch it again.
    BOOL external = sender.draggingSource == nil;
    BOOL files = [sender.draggingPasteboard canReadObjectForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    [self indicate:external && files && (sender.draggingSourceOperationMask & NSDragOperationCopy)];
    return self.receiving ? NSDragOperationCopy : NSDragOperationNone;
}
- (NSDragOperation)draggingUpdated:(id<NSDraggingInfo>)sender {
    return self.receiving ? NSDragOperationCopy : NSDragOperationNone;
}
- (void)draggingExited:(id<NSDraggingInfo>)sender { [self indicate:NO]; }
- (void)draggingEnded:(id<NSDraggingInfo>)sender { [self indicate:NO]; }
- (BOOL)prepareForDragOperation:(id<NSDraggingInfo>)sender { return self.receiving; }
- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender {
    if (!self.receiving) return NO;
    [self indicate:NO];
    NSArray<NSURL *> *urls = [sender.draggingPasteboard readObjectsForClasses:@[NSURL.class]
        options:@{NSPasteboardURLReadingFileURLsOnlyKey: @YES}];
    // Keep the strings alive until Rust has copied every path. No filesystem IO on the UI thread.
    NSMutableArray<NSString *> *paths = [NSMutableArray array];
    for (NSURL *url in urls) {
        NSString *path = url.filePathURL.path;
        if (path.isAbsolutePath) [paths addObject:path];
    }
    if (!paths.count) return NO;
    const char **values = calloc(paths.count, sizeof(*values));
    if (!values) return NO;
    for (NSUInteger i = 0; i < paths.count; i++) values[i] = paths[i].UTF8String;
    self.files(values, paths.count);
    free(values);
    return YES;
}
@end

bool hand_install_drop(void *window, CompanionDrag drag, CompanionFiles files, CompanionPointer pointer) {
    NSWindow *win = (__bridge NSWindow *)window;
    NSView *host = win.contentView;
    if (!host || !NSThread.isMainThread) return false;
    HandDropSurface *surface = [[HandDropSurface alloc] initWithFrame:host.bounds];
    surface.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    surface.drag = drag;
    surface.files = files;
    surface.pointer = pointer;
    [surface registerForDraggedTypes:@[NSPasteboardTypeFileURL]];
    [surface addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect
        options:NSTrackingActiveAlways | NSTrackingInVisibleRect | NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited
        owner:surface userInfo:nil]];
    win.acceptsMouseMovedEvents = YES;
    [host addSubview:surface positioned:NSWindowAbove relativeTo:nil];
    return true;
}

// Build with clang -fobjc-arc -framework AppKit tests/macos-companion-drop.m -o /tmp/hand-drop-test
#import "../src-tauri/src/companion_drop.m"
#include <assert.h>

@interface HandTestDrag : NSObject
@property(nonatomic, strong) NSPasteboard *draggingPasteboard;
@property(nonatomic, strong) id draggingSource;
@property(nonatomic) NSDragOperation draggingSourceOperationMask;
@end
@implementation HandTestDrag
@end

static int transitions, batches;
static bool highlighted;
static void indicate(bool active) { transitions++; highlighted = active; }
static void receive(const char *const *paths, size_t count) {
    batches++;
    assert(count == 2);
    assert(strcmp(paths[0], "/tmp/项目 一.pdf") == 0);
    assert(strcmp(paths[1], "/tmp/第二项.txt") == 0);
}
static NSPoint cursor;
static void point(double x, double y) { cursor = NSMakePoint(x, y); }

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,81,79)
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        assert(hand_install_drop((__bridge void *)window, indicate, receive, point));
        HandDropSurface *surface = (HandDropSurface *)window.contentView.subviews.lastObject;
        assert([surface.registeredDraggedTypes containsObject:NSPasteboardTypeFileURL]);
        assert(surface.trackingAreas.firstObject.options & NSTrackingActiveAlways);
        assert([surface hitTest:NSMakePoint(30,30)] == nil);
        // Growing for the canopy, returning home and opening the list must keep the drop surface aligned.
        for (NSValue *value in @[[NSValue valueWithSize:NSMakeSize(156,166)],
                                 [NSValue valueWithSize:NSMakeSize(81,79)],
                                 [NSValue valueWithSize:NSMakeSize(365,208)]]) {
            [window setContentSize:value.sizeValue];
            assert(NSEqualSizes(surface.frame.size, window.contentView.bounds.size));
        }

        // Even a non-key window must report CSS coordinates after the pocket expands.
        NSTrackingAreaOptions tracking = surface.trackingAreas.firstObject.options;
        assert(tracking & NSTrackingMouseMoved);
        assert(tracking & NSTrackingMouseEnteredAndExited);
        assert(tracking & NSTrackingInVisibleRect);
        NSEvent *movement = [NSEvent mouseEventWithType:NSEventTypeMouseMoved
            location:NSMakePoint(98,184) modifierFlags:0 timestamp:0 windowNumber:window.windowNumber
            context:nil eventNumber:0 clickCount:0 pressure:0];
        [surface mouseMoved:movement];
        assert(NSEqualPoints(cursor, NSMakePoint(98,24)));
        [surface mouseExited:movement];
        assert(NSEqualPoints(cursor, NSMakePoint(-1,-1)));

        HandTestDrag *info = [HandTestDrag new];
        id<NSDraggingInfo> drag = (id<NSDraggingInfo>)info;
        NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
        info.draggingPasteboard = board;
        info.draggingSourceOperationMask = NSDragOperationCopy;
        [board writeObjects:@[@"plain text"]];
        assert([surface draggingEntered:drag] == NSDragOperationNone);
        [board clearContents];
        [board writeObjects:@[[NSURL fileURLWithPath:@"/tmp/项目 一.pdf"],
                              [NSURL fileURLWithPath:@"/tmp/第二项.txt"]]];
        info.draggingSource = window;
        assert([surface draggingEntered:drag] == NSDragOperationNone);
        info.draggingSource = nil;
        assert([surface draggingEntered:drag] == NSDragOperationCopy && highlighted);
        [surface draggingExited:drag];
        assert(!highlighted && ![surface performDragOperation:drag] && !batches);
        assert([surface draggingEntered:drag] == NSDragOperationCopy);
        assert([surface draggingUpdated:drag] == NSDragOperationCopy);
        assert([surface prepareForDragOperation:drag] && [surface performDragOperation:drag]);
        [surface draggingEnded:drag];
        assert(batches == 1 && transitions == 4 && !highlighted);
        [board releaseGlobally];
        puts("macOS companion drag and tracking tests passed");
    }
    return 0;
}

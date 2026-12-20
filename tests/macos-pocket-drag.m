// clang -fobjc-arc -framework AppKit -framework Vision -framework ApplicationServices -framework CoreGraphics tests/macos-pocket-drag.m -o /tmp/pocket-drag-test
#import "../src-tauri/src/vision.m"
#include <assert.h>

int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        const char *paths[] = { "/tmp/项目 一.pdf", "/tmp", "/tmp/另一目录/项目 一.pdf" };
        NSArray<NSDraggingItem *> *items = desk_drag_items(paths, 3, NSMakePoint(20, 30));
        assert(items.count == 3);
        for (NSUInteger i = 0; i < items.count; ++i) {
            NSURL *url = items[i].item;
            assert(url.isFileURL && [url.path isEqualToString:@(paths[i])]);
            assert(!NSIsEmptyRect(items[i].draggingFrame));
        }
        assert(desk_drag_items(paths, 1, NSZeroPoint).count == 1);
        assert(!desk_drag_items(paths, 0, NSZeroPoint));
        const char *bad[] = { paths[0], "relative" };
        assert(!desk_drag_items(bad, 2, NSZeroPoint));
        DeskPocketSource *source = [DeskPocketSource new];
        // The source consults only the context. AppKit owns the real drag session.
        id session = [NSObject new];
        assert([source draggingSession:session sourceOperationMaskForDraggingContext:NSDraggingContextOutsideApplication]
            == NSDragOperationCopy);
    }
}

#import <Vision/Vision.h>
#include <string.h>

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
        if (@available(macOS 11.0, *)) {
            request.recognitionLanguages = @[@"zh-Hans", @"en-US"];
        }
        if (![handler performRequests:@[request] error:nil]) return NULL;
        NSMutableArray<NSString *> *lines = [NSMutableArray array];
        for (VNRecognizedTextObservation *line in request.results) {
            NSString *text = [line topCandidates:1].firstObject.string;
            if (text.length) [lines addObject:text];
        }
        return strdup([lines componentsJoinedByString:@"\n"].UTF8String);
    }
}

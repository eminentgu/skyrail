import Foundation
import ScreenCaptureKit
import VideoToolbox
import CoreAudio

// One writer serializes Annex B video and planar stereo Float32 audio.
private let outputLock = NSLock()
private func send(_ tag: UInt8, _ payload: Data) {
    outputLock.lock()
    defer { outputLock.unlock() }
    var packet = Data([tag])
    var size = UInt32(payload.count).bigEndian
    withUnsafeBytes(of: &size) { packet.append(contentsOf: $0) }
    packet.append(payload)
    FileHandle.standardOutput.write(packet)
}

private func compressed(_ sample: CMSampleBuffer) {
    guard let format = sample.formatDescription, let block = sample.dataBuffer else { return }
    let prefix: [UInt8] = [0, 0, 0, 1]
    var data = Data()
    let info = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[String: Any]]
    if info?.first?[kCMSampleAttachmentKey_NotSync as String] as? Bool != true {
        for index in 0...1 {
            var ptr: UnsafePointer<UInt8>?
            var size = 0
            guard CMVideoFormatDescriptionGetH264ParameterSetAtIndex(format, parameterSetIndex: index,
                parameterSetPointerOut: &ptr, parameterSetSizeOut: &size,
                parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil) == noErr, let ptr else { return }
            data.append(contentsOf: prefix)
            data.append(ptr, count: size)
        }
    }
    guard let bytes = try? block.dataBytes() else { return }
    var offset = 0
    while offset + 4 <= bytes.count {
        let length = bytes[offset..<offset+4].reduce(0) { ($0 << 8) + Int($1) }
        offset += 4
        guard length > 0, length <= bytes.count - offset else { return }
        data.append(contentsOf: prefix)
        data.append(bytes[offset..<offset+length])
        offset += length
    }
    send(1, data)
}

final class Capture: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    var encoder: VTCompressionSession!
    var last: CVPixelBuffer?
    var lastTime = 0.0
    func setup(_ w: Int, _ h: Int) {
        let spec = [kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true] as CFDictionary
        guard VTCompressionSessionCreate(allocator: nil, width: Int32(w), height: Int32(h),
            codecType: kCMVideoCodecType_H264, encoderSpecification: spec,
            imageBufferAttributes: nil, compressedDataAllocator: nil,
            outputCallback: { _, _, status, _, sample in
                if status == noErr, let sample { compressed(sample) }
            }, refcon: nil, compressionSessionOut: &encoder) == noErr else { exit(3) }
        let props: [CFString: Any] = [
            kVTCompressionPropertyKey_RealTime: true,
            kVTCompressionPropertyKey_AllowFrameReordering: false,
            kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_H264_Baseline_AutoLevel,
            kVTCompressionPropertyKey_AverageBitRate: 3000000,
            kVTCompressionPropertyKey_ExpectedFrameRate: 30,
            kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: 1.0
        ]
        guard VTSessionSetProperties(encoder, propertyDictionary: props as CFDictionary) == noErr else { exit(4) }
    }
    func encode(_ image: CVPixelBuffer) {
        last = image
        lastTime = ProcessInfo.processInfo.systemUptime
        let pts = CMTime(seconds: lastTime, preferredTimescale: 90000)
        if VTCompressionSessionEncodeFrame(encoder, imageBuffer: image, presentationTimeStamp: pts,
            duration: .invalid, frameProperties: nil, sourceFrameRefcon: nil, infoFlagsOut: nil) != noErr { exit(5) }
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { exit(6) }
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        if type == .audio {
            guard let desc = sample.formatDescription?.audioStreamBasicDescription,
                  desc.mSampleRate == 48000, desc.mChannelsPerFrame == 2,
                  desc.mFormatFlags & kAudioFormatFlagIsFloat != 0,
                  desc.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0,
                  let data = try? sample.dataBuffer?.dataBytes(), data.count == sample.numSamples * 8 else { return }
            send(2, Data(data))
        } else if type == .screen, let image = sample.imageBuffer,
            let meta = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[SCStreamFrameInfo:Any]],
            meta.first?[.status] as? Int == SCFrameStatus.complete.rawValue { encode(image) }
    }
}

@main struct Host {
    static func main() async throws {
        let capture = Capture()
        if CommandLine.arguments.contains("--test-pattern") {
            capture.setup(640, 360)
            var image: CVPixelBuffer?
            CVPixelBufferCreate(nil, 640, 360, kCVPixelFormatType_32BGRA, nil, &image)
            guard let image else { exit(7) }
            CVPixelBufferLockBaseAddress(image, [])
            memset(CVPixelBufferGetBaseAddress(image), 100, CVPixelBufferGetDataSize(image))
            CVPixelBufferUnlockBaseAddress(image, [])
            let tone = (0..<1920).map { Float(sin(Double($0 % 960) * Double.pi / 48) * 0.2) }
            let audio = tone.withUnsafeBytes { Data($0) }
            for _ in 0..<300 {
                capture.encode(image)
                send(2, audio)
                try await Task.sleep(nanoseconds: 20_000_000)
            }
            VTCompressionSessionCompleteFrames(capture.encoder, untilPresentationTimeStamp: .invalid)
            return
        }
        guard CGPreflightScreenCaptureAccess() else { exit(1) }
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard content.displays.count == 1, let display = content.displays.first else { exit(2) }
        let config = SCStreamConfiguration()
        let scale = min(1, 1280 / Double(display.width), 720 / Double(display.height))
        config.width = Int(Double(display.width) * scale) & ~1
        config.height = Int(Double(display.height) * scale) & ~1
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.queueDepth = 3
        config.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        config.capturesAudio = CommandLine.arguments.contains("--audio")
        config.sampleRate = 48000
        config.channelCount = 2
        capture.setup(config.width, config.height)
        let stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []),
                              configuration: config, delegate: capture)
        let queue = DispatchQueue(label: "skyrail.video")
        try stream.addStreamOutput(capture, type: .screen, sampleHandlerQueue: queue)
        if config.capturesAudio {
            try stream.addStreamOutput(capture, type: .audio, sampleHandlerQueue: DispatchQueue(label: "skyrail.audio"))
        }
        try await stream.startCapture()
        // Repeat idle frames for newly joined decoders and the browser stall watchdog.
        let parent = getppid()
        while true {
            guard let session = CGSessionCopyCurrentDictionary() as? [String:Any],
                  session["CGSSessionScreenIsLocked"] as? Bool != true,
                  session[kCGSessionOnConsoleKey as String] as? Bool == true,
                  getppid() == parent, parent != 1,
                  CGMainDisplayID() == display.displayID else { exit(8) }
            try await Task.sleep(nanoseconds: 500_000_000)
            queue.async {
                if let image = capture.last, ProcessInfo.processInfo.systemUptime - capture.lastTime >= 0.5 {
                    capture.encode(image)
                }
            }
        }
    }
}

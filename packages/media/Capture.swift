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
    func setup(_ w: Int, _ h: Int, fps: Int, mbps: Int) {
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
            kVTCompressionPropertyKey_AverageBitRate: mbps * 1_000_000,
            kVTCompressionPropertyKey_ExpectedFrameRate: fps,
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
        func option(_ key: String, _ fallback: Int) -> Int {
            let args = CommandLine.arguments
            guard let i = args.firstIndex(of: key) else { return fallback }
            guard i+1 < args.count, let value = Int(args[i+1]) else { exit(9) }
            return value
        }
        let fps = option("--fps", 30), mbps = option("--mbps", 3)
        let height = option("--height", 720), width = height * 16 / 9
        guard [540,720,1080,1440,2160].contains(height), [15,30,60,90,120].contains(fps),
              (1...100).contains(mbps) else { exit(9) }
        let capture = Capture()
        if CommandLine.arguments.contains("--test-pattern") {
            capture.setup(width, height, fps: fps, mbps: mbps)
            var image: CVPixelBuffer?
            CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
                [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &image)
            guard let image else { exit(7) }
            CVPixelBufferLockBaseAddress(image, [])
            for plane in 0...1 {
                memset(CVPixelBufferGetBaseAddressOfPlane(image, plane), plane == 0 ? 100 : 128,
                       CVPixelBufferGetBytesPerRowOfPlane(image, plane) * CVPixelBufferGetHeightOfPlane(image, plane))
            }
            CVPixelBufferUnlockBaseAddress(image, [])
            let tone = (0..<1920).map { Float(sin(Double($0 % 960) * Double.pi / 48) * 0.2) }
            let audio = tone.withUnsafeBytes { Data($0) }
            var audioFrames = 0
            let start = ProcessInfo.processInfo.systemUptime
            for n in 0..<(fps * 8) {
                capture.encode(image)
                while audioFrames * fps < (n+1) * 50 {
                    send(2, audio)
                    audioFrames += 1
                }
                let delay = start + Double(n+1) / Double(fps) - ProcessInfo.processInfo.systemUptime
                if delay > 0 { usleep(UInt32(delay * 1_000_000)) }
            }
            VTCompressionSessionCompleteFrames(capture.encoder, untilPresentationTimeStamp: .invalid)
            return
        }
        guard CGPreflightScreenCaptureAccess() else { exit(1) }
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard content.displays.count == 1, let display = content.displays.first else { exit(2) }
        let config = SCStreamConfiguration()
        // SCDisplay dimensions are points on Retina displays.
        let filter = SCContentFilter(display: display, excludingWindows: [])
        let scale = min(Double(filter.pointPixelScale), Double(width)/Double(display.width),
                        Double(height)/Double(display.height))
        config.width = Int(Double(display.width) * scale) & ~1
        config.height = Int(Double(display.height) * scale) & ~1
        config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
        config.queueDepth = 3
        config.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        config.capturesAudio = CommandLine.arguments.contains("--audio")
        config.sampleRate = 48000
        config.channelCount = 2
        capture.setup(config.width, config.height, fps: fps, mbps: mbps)
        let stream = SCStream(filter: filter,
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

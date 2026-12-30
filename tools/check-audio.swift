import Foundation
import AVFoundation

// Read a short PCM window using macOS' playback framework. Never render or save audio.
@main
struct CheckAudio {
    struct Result: Encodable {
        var enabled: Bool
        var channels: UInt32 = 0
        var frames = 0
        var peak = 0
        var error: Int?
    }

    static func check(_ asset: AVAsset, track: AVAssetTrack, offset: Double?) async -> Result {
        var result = Result(enabled: false)
        do {
            result.enabled = try await track.load(.isEnabled)
            let formats = try await track.load(.formatDescriptions)
            if let first = formats.first, let description = CMAudioFormatDescriptionGetStreamBasicDescription(first) {
                result.channels = description.pointee.mChannelsPerFrame
            }
            let reader = try AVAssetReader(asset: asset)
            let range = try await track.load(.timeRange)
            let start = offset.map {CMTime(seconds: $0, preferredTimescale: 48000)} ?? range.start
            reader.timeRange = CMTimeRange(start: start, duration: CMTime(seconds: 3, preferredTimescale: 48000))
            let settings: [String:Any] = [
                AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false
            ]
            let output = AVAssetReaderTrackOutput(track:track, outputSettings:settings)
            guard reader.canAdd(output) else { result.error = -1; return result }
            reader.add(output)
            guard reader.startReading() else { result.error = (reader.error as NSError?)?.code ?? -2; return result }
            while let sample = output.copyNextSampleBuffer() {
                guard let block = CMSampleBufferGetDataBuffer(sample) else {continue}
                let length = CMBlockBufferGetDataLength(block)
                guard length > 0 else { continue }
                var pcm = [Int16](repeating:0, count:(length+1)/2)
                let code = pcm.withUnsafeMutableBytes { buffer in
                    CMBlockBufferCopyDataBytes(block, atOffset:0, dataLength:length, destination:buffer.baseAddress!)
                }
                if code != kCMBlockBufferNoErr { result.error = Int(code); return result }
                result.frames += CMSampleBufferGetNumSamples(sample)
                for value in pcm {
                    result.peak = max(result.peak, abs(Int(value)))
                }
            }
            if reader.status == .failed { result.error = (reader.error as NSError?)?.code ?? -3 }
        } catch { result.error = (error as NSError).code }
        return result
    }
    static func main() async throws {
        let args = CommandLine.arguments
        guard args.count >= 2 else { exit(2) }
        let asset = AVURLAsset(url:URL(fileURLWithPath:args[1]))
        let tracks = try await asset.loadTracks(withMediaType:.audio)
        let offset = args.count >= 3 ? Double(args[2]) : nil
        let primaryOnly = args.dropFirst(2).contains("--primary")
        var results: [Result] = []
        for track in tracks {
            results.append(await check(asset,track:track,offset:offset))
            if primaryOnly { break }
        }
        print(String(decoding:try JSONEncoder().encode(results),as:UTF8.self))
    }
}

"""One send-only peer. Signaling is confined to the parent's stdio."""
import asyncio
import json
import struct
import sys
import time
from fractions import Fraction

import av
from aiortc import (MediaStreamTrack, RTCConfiguration, RTCIceServer,
                    RTCPeerConnection, RTCRtpSender, RTCSessionDescription)


class Track(MediaStreamTrack):
    def __init__(self, kind):
        super().__init__()
        self.kind = kind
        self.frames = asyncio.Queue(6 if kind == 'video' else 12)

    async def recv(self):
        return await self.frames.get()


async def pump(reader, video, audio):
    start = time.monotonic()
    samples = 0
    resampler = av.AudioResampler(format="s16", layout="stereo", rate=48000)
    last = -1
    while True:
        kind, size = struct.unpack('!BI', await reader.readexactly(5))
        if not 0 < size <= 8_000_000:
            raise ValueError('invalid sample')
        data = await reader.readexactly(size)
        if kind == 1:
            frame = av.Packet(data)
            last = max(last + 1, int((time.monotonic() - start) * 90000))
            frame.pts = last
            frame.time_base = Fraction(1, 90000)
            # Never drop arbitrary interdependent H264 packets. Fail back to
            # screen sharing if the sender cannot drain the bounded queue.
            video.frames.put_nowait(frame)
        elif audio and size % 8 == 0:
            frame = av.AudioFrame(format='fltp', layout='stereo', samples=size // 8)
            frame.planes[0].update(data[:size // 2])
            frame.planes[1].update(data[size // 2:])
            frame.pts = samples
            samples += frame.samples
            frame.sample_rate = 48000
            frame.time_base = Fraction(1, 48000)
            for converted in resampler.resample(frame):
                audio.frames.put_nowait(converted)


async def main():
    request = json.loads(sys.stdin.readline())
    pc = RTCPeerConnection(RTCConfiguration(
        iceServers=[RTCIceServer(**s) for s in request['servers']]))
    video = Track('video')
    audio = Track('audio') if request['audio'] else None
    closed = asyncio.Event()
    connected = asyncio.Event()

    @pc.on('connectionstatechange')
    def state():
        if pc.connectionState == 'connected':
            connected.set()
        if pc.connectionState in ('closed', 'failed', 'disconnected'):
            closed.set()

    for track, codec in [(video, 'video/H264'), (audio, 'audio/opus')]:
        if track:
            transceiver = pc.addTransceiver(track, direction='sendonly')
            transceiver.setCodecPreferences([c for c in RTCRtpSender.getCapabilities(track.kind).codecs
                                             if c.mimeType.lower() == codec.lower()])
    await pc.setRemoteDescription(RTCSessionDescription(sdp=request['offer'], type='offer'))
    await pc.setLocalDescription(await pc.createAnswer())
    print(json.dumps({'sdp': pc.localDescription.sdp}), flush=True)
    await asyncio.wait_for(connected.wait(), 12)
    args = [sys.argv[1]]
    if 'video' in request:
        for key in ('height', 'fps', 'mbps'):
            args.extend(['--' + key, str(int(request['video'][key]))])
    if audio:
        args.append('--audio')
    if '--test-pattern' in sys.argv[2:]:
        args.append('--test-pattern')
    child = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE,
                                                 stdin=asyncio.subprocess.DEVNULL)
    try:
        parent = asyncio.StreamReader()
        await asyncio.get_running_loop().connect_read_pipe(
            lambda: asyncio.StreamReaderProtocol(parent), sys.stdin)
        tasks = [asyncio.create_task(coro) for coro in
                 (pump(child.stdout, video, audio), closed.wait(), parent.read(1))]
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for completed in done:
            completed.result()
        for task in tasks:
            task.cancel()
    finally:
        if child.returncode is None:
            child.kill()
        await child.communicate()
        await pc.close()


if __name__ == '__main__':
    asyncio.run(main())

"""One send-only peer. Signaling is confined to the parent's stdio."""
import asyncio
import json
import os
import struct
import sys
import time
from fractions import Fraction
from pathlib import Path

import av
from aiortc import (MediaStreamTrack, RTCConfiguration, RTCIceServer,
                    RTCPeerConnection, RTCRtpSender, RTCSessionDescription)


def trace(event):
    if '--test-pattern' in sys.argv:
        return
    target = Path(__file__).resolve().parents[2] / '.data' / 'rtc-stage.log'
    try:
        if time.time() > target.with_name('rtc-debug').stat().st_mtime + 3600:
            return
        with os.fdopen(os.open(target, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600), 'a') as log:
            print(time.strftime('%H:%M:%S'), os.getpid(), event, file=log)
    except OSError:
        pass


class Track(MediaStreamTrack):
    def __init__(self, kind):
        super().__init__()
        self.kind = kind
        self.frames = asyncio.Queue(6 if kind == 'video' else 12)

    async def recv(self):
        return await self.frames.get()


async def enqueue(track, frame):
    # A single pipe read can deliver several frames. Give the sender a
    # scheduling turn before treating a short burst as a stalled connection.
    if not track.frames.full():
        track.frames.put_nowait(frame)
        return
    try:
        await asyncio.wait_for(track.frames.put(frame), timeout=0.15)
    except asyncio.TimeoutError:
        trace(track.kind + ' stalled')
        raise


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
            if last == -1:
                trace('first video')
            frame = av.Packet(data)
            last = max(last + 1, int((time.monotonic() - start) * 90000))
            frame.pts = last
            frame.time_base = Fraction(1, 90000)
            # Never drop arbitrary interdependent H264 packets. Fail back to
            # screen sharing if the sender cannot drain the bounded queue.
            await enqueue(video, frame)
        elif audio and size % 8 == 0:
            frame = av.AudioFrame(format='fltp', layout='stereo', samples=size // 8)
            frame.planes[0].update(data[:size // 2])
            frame.planes[1].update(data[size // 2:])
            frame.pts = samples
            samples += frame.samples
            frame.sample_rate = 48000
            frame.time_base = Fraction(1, 48000)
            for converted in resampler.resample(frame):
                await enqueue(audio, converted)


async def main():
    trace('started')
    request = json.loads(sys.stdin.readline())
    trace('offer iceServers=' + str(len(request['servers'])))
    pc = RTCPeerConnection(RTCConfiguration(
        iceServers=[RTCIceServer(**s) for s in request['servers']]))
    video = Track('video')
    audio = Track('audio') if request['audio'] else None
    closed = asyncio.Event()
    connected = asyncio.Event()

    @pc.on('connectionstatechange')
    def state():
        trace('peer ' + pc.connectionState)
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
    candidates = [line for line in request['offer'].splitlines() if line.startswith('a=candidate:')]
    ice = pc.getTransceivers()[0].sender.transport.transport
    trace(f'answer offered={len(candidates)} mdns={sum(".local " in line for line in candidates)} '
          f'remote={len(ice.getRemoteCandidates())} local={len(ice.iceGatherer.getLocalCandidates())}')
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
    trace('capture launched')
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
            try:
                await asyncio.wait_for(child.wait(), 0.1)
            except asyncio.TimeoutError:
                pass
        trace('capture exit ' + str(child.returncode))
        if child.returncode is None:
            child.kill()
        await child.communicate()
        await pc.close()


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except Exception as exc:
        trace(type(exc).__name__)
        raise

"""Exercise native hardware, signaling, ICE, DTLS, SRTP and decoding without capturing user data."""
import asyncio
import json
import os
import sys
import time
from pathlib import Path

from aiortc import RTCIceServer, RTCConfiguration, RTCPeerConnection, RTCSessionDescription


stun = os.getenv('SKYRAIL_TEST_STUN')


def candidates(sdp):
    if not stun:
        return sdp
    lines = [line for line in sdp.splitlines()
             if not line.startswith('a=candidate:') or ' typ srflx' in line]
    if not any(line.startswith('a=candidate:') for line in lines):
        raise RuntimeError('STUN produced no mapped candidates')
    return '\r\n'.join(lines) + '\r\n'


async def check():
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[RTCIceServer(urls=stun)] if stun else []))
    for kind in ('video', 'audio'):
        peer.addTransceiver(kind, direction='recvonly')
    await peer.setLocalDescription(await peer.createOffer())
    process = await asyncio.create_subprocess_exec(
        sys.executable, '-I', str(Path(__file__).with_name('peer.py')),
        '.data/SkyrailVideo', '--test-pattern', stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE)
    try:
        height, fps, mbps = map(int, sys.argv[1:] or [720, 30, 3])
        offer = dict(offer=candidates(peer.localDescription.sdp), servers=[dict(urls=stun)] if stun else [], audio=True,
                     video=dict(height=height, fps=fps, mbps=mbps))
        process.stdin.write(json.dumps(offer).encode() + b'\n')
        answer = json.loads(await process.stdout.readline())
        await peer.setRemoteDescription(RTCSessionDescription(sdp=candidates(answer['sdp']), type='answer'))
        assert 'H264' in answer['sdp'] and 'opus' in answer['sdp'].lower()
        for receiver in peer.getReceivers():
            frame = await receiver.track.recv()
            if receiver.track.kind == 'video':
                assert (frame.width, frame.height) == (height * 16 // 9, height)
                print(frame.width, frame.height, 'target', fps, 'fps', mbps, 'Mbps')
                for _ in range(8):
                    await receiver.track.recv()
                start = time.monotonic()
                count = 0
                while time.monotonic() - start < 3:
                    await receiver.track.recv()
                    count += 1
                print('decoded fps over 3 seconds', round(count / (time.monotonic() - start), 1))
            else:
                assert frame.sample_rate == 48000
                assert any(bytes(frame.planes[0]))
            print(receiver.track.kind, 'decoded')
        process.stdin.close()
        await asyncio.wait_for(process.wait(), 4)
        assert process.returncode == 0
    finally:
        await peer.close()
        if process.returncode is None:
            process.kill()
            await process.wait()


asyncio.run(asyncio.wait_for(check(), 30))

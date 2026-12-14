"""Exercise native hardware, signaling, ICE, DTLS, SRTP and decoding without capturing user data."""
import asyncio
import json
import sys
from pathlib import Path

from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription


async def check():
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    for kind in ('video', 'audio'):
        peer.addTransceiver(kind, direction='recvonly')
    await peer.setLocalDescription(await peer.createOffer())
    process = await asyncio.create_subprocess_exec(
        sys.executable, '-I', str(Path(__file__).with_name('peer.py')),
        '.data/SkyrailVideo', '--test-pattern', stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE)
    try:
        offer = dict(offer=peer.localDescription.sdp, servers=[], audio=True)
        process.stdin.write(json.dumps(offer).encode() + b'\n')
        answer = json.loads(await process.stdout.readline())
        await peer.setRemoteDescription(RTCSessionDescription(sdp=answer['sdp'], type='answer'))
        assert 'H264' in answer['sdp'] and 'opus' in answer['sdp'].lower()
        for receiver in peer.getReceivers():
            frame = await receiver.track.recv()
            if receiver.track.kind == 'video':
                assert (frame.width, frame.height) == (640, 360)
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

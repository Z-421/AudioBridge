"""Test actual DTLS-SRTP media locally with aiortc and the app's signaling codec.
The OS exposes loopback only. Map that test address to a private fixture address
while exercising the browser's LAN-only signaling validation, then map back.
"""

import asyncio, math, os, sys, threading
from pathlib import Path
from unittest.mock import patch
from playwright.async_api import async_playwright
from aiortc import (
    RTCPeerConnection,
    RTCConfiguration,
    RTCSessionDescription,
    AudioStreamTrack,
)
from av import AudioFrame
from array import array

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import listen


class Tone(AudioStreamTrack):
    async def recv(self):
        timing = await super().recv()
        frame = AudioFrame(format="s16", layout="mono", samples=timing.samples)
        frame.pts = timing.pts
        frame.time_base = timing.time_base
        frame.sample_rate = timing.sample_rate
        frame.planes[0].update(
            array(
                "h",
                (
                    int(4000 * math.sin(2 * math.pi * i / 16))
                    for i in range(frame.samples)
                ),
            ).tobytes()
        )
        return frame


async def run():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM") or None
        )
        page = await browser.new_page()
        await page.goto("http://127.0.0.1:8765/")

        async def send(p, remote, desc):
            await p.setLocalDescription(desc)
            obj = await page.evaluate(
                """async input=>{
                const encoded=await pack(input);
                return await unpack(encoded);
            }""",
                dict(sdp=p.localDescription.sdp.replace("127.0.0.1", "192.168.1.23")),
            )
            await remote.setRemoteDescription(
                RTCSessionDescription(
                    sdp=obj["sdp"].replace("192.168.1.23", "127.0.0.1"), type=desc.type
                )
            )

        a, b = [RTCPeerConnection(RTCConfiguration(iceServers=[])) for _ in range(2)]
        try:
            tx = a.addTransceiver("audio", direction="sendonly")
            await send(a, b, await a.createOffer())
            await send(b, a, await b.createAnswer())
            assert tx.sender.track is None
            tx.sender.replaceTrack(Tone())
            track = b.getReceivers()[0].track
            frames = [await asyncio.wait_for(track.recv(), 5) for i in range(5)]
            assert any(max(array("h", bytes(f.planes[0]))) > 50 for f in frames)
            assert tx.sender.transport.state == "connected"
            print(
                "PASS DTLS connected, 5 audio frames, nonzero decoded samples (aiortc loopback)"
            )
        finally:
            await a.close()
            await b.close()
            await browser.close()


with listen.http.server.HTTPServer(listen.ADDRESS, listen.Handler) as phone:
    threading.Thread(target=phone.serve_forever, daemon=True).start()
    with patch("aioice.ice.get_host_addresses", return_value=["127.0.0.1"]):
        asyncio.run(run())

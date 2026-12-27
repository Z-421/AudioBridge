"""Two Chromium pages with real WebRTC. Substitute a synthetic tone for Chrome's tab picker."""

import os, threading, sys
from pathlib import Path
from io import BytesIO
from PIL import Image
import zxingcpp
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import listen

os.chdir(ROOT / "Chrome")


class Sender(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


with ThreadingHTTPServer(listen.ADDRESS, listen.Handler) as phone, ThreadingHTTPServer(
    ("127.0.0.1", 0), Sender
) as mac, sync_playwright() as pw:
    for s in [phone, mac]:
        threading.Thread(target=s.serve_forever, daemon=True).start()
    browser = pw.chromium.launch(
        executable_path=os.environ.get("CHROMIUM") or None,
        args=["--autoplay-policy=no-user-gesture-required"],
    )
    a, b = browser.new_page(), browser.new_page(viewport={"width": 390, "height": 844})
    for p in (a, b):
        p.set_default_timeout(10000)
        p.on("pageerror", lambda error: print(error))
        p.on("console", lambda msg: print(msg.text[:110]))
    # For machines without a network adapter, exercise real browser SDP, QR,
    # and UI with a fixture host candidate. Never deployed to users.
    fixture = os.getenv("PAIR_ONLY") == "1"
    if fixture:
        for page in [a, b]:
            page.add_init_script("""const NativePeer=RTCPeerConnection;
            window.RTCPeerConnection=class extends NativePeer {
              get connectionState(){return super.connectionState==="closed"?"closed":(this.testState||"new");}
              get iceConnectionState(){return this.testState||"new";}
              get iceGatheringState(){return "complete"}
              get localDescription(){
                const d=super.localDescription;
                return {sdp:d.sdp+"a=candidate:1 1 udp 2122260223 bridge-test.local 53234 typ host generation 0\\r\\n"};
              }
            }""")
    a.add_init_script("""if (navigator.mediaDevices) {window.chrome=window.chrome||{};
    chrome.tabCapture={getMediaStreamId:async()=> 'synthetic'};
    window.changed=null;
    const event={addListener(){},removeListener(){}};
    chrome.tabCapture.onStatusChanged=event;
    window.source='https://www.youtube.com/watch?v=fixture';
    chrome.runtime={};
    chrome.tabs={get:async()=>({url:window.source,status:'complete'}),
      onUpdated:{addListener(f){window.changed=f},removeListener(){window.changed=null}},
      onRemoved:event,onReplaced:event};
    window.allowSync=false;
    chrome.permissions={contains:async()=>window.allowSync,request:async request=>request.permissions.join()==='scripting' && window.allowSync};
    chrome.scripting={executeScript:async d=>{
      if(d.target.tabId!==42 || d.target.frameIds.join()!=='0'|| d.world!=='ISOLATED')throw Error('wrong target');
      return [{documentId:'test-source'}];
    }};
    window.uiDelay=null;
    chrome.tabs.update=async()=>{};
    chrome.tabs.connect=(tab,opts)=>{
      if(tab!==42 || opts.documentId!=='test-source')throw Error('wrong document');
      return {onMessage:event,onDisconnect:{addListener(f){window.dropPort=f}},postMessage:n=>window.uiDelay=n,disconnect:()=>window.uiDelay=null};
    };
    window.calls=0;
    navigator.mediaDevices.getUserMedia=async constraints=>{
      if(constraints.video!==false || constraints.audio.mandatory.chromeMediaSource!=='tab')throw Error('wrong capture');
      window.calls++;
      window.ac=new AudioContext();await ac.resume();
      const tone=ac.createOscillator(), sink=ac.createMediaStreamDestination();
      tone.connect(sink);tone.start();return sink.stream;
    }}""")

    def start():
        a.goto("about:blank")
        a.goto("http://127.0.0.1:%s/sender.html#42" % mac.server_port)
        a.wait_for_selector("#pair:visible,#ended:visible")
        assert not a.is_visible("#ended"), a.inner_text("#reason")
        # Keep synthetic invitations on the local test server.
        assert a.is_checked("#hosted")
        a.uncheck("#hosted")
        ticket = a.input_value("#ticket")
        assert ticket.startswith("http://127.0.0.1:8765/#AB1.")
        img = Image.open(BytesIO(a.locator("#qr").screenshot()))
        result = zxingcpp.read_barcode(img)
        assert result and result.text == ticket, "QR decode"
        b.goto("about:blank")
        b.goto(ticket)
        assert b.input_value("#invite") == ticket.split("#")[1]
        b.click("#prepare")
        b.wait_for_selector("#verify:visible,#ended:visible")
        assert not b.is_visible("#ended"), b.inner_text("#reason")
        return b.input_value("#reply")

    old = start()
    assert a.evaluate(
        "streamSite('https://www.twitch.tv/stream')==='twitch.tv' && site==='youtube.com'"
    )
    assert a.evaluate("""()=>{
      const check=(addr,type="host")=>local("a=candidate:1 1 udp 1 "+addr+" 1234 typ "+type);
      return check('192.168.1.1') && check('demo.local') && !check('192.168.1.1','relay')
       && !check('192.168.1.1','srflx') && !check('203.0.113.1')
       && !check('host.example.com') && pc.getConfiguration().iceServers.length===0;
    }""")
    print("PASS candidate policy, no external ICE services")
    a.click("#stop")
    b.click("#stop")
    reply = start()
    a.fill("#reply", old)
    a.click("#check")
    a.wait_for_selector("#ended")
    assert a.evaluate("calls") == 0 and "Wrong" in a.inner_text("#reason")
    print("PASS stale reply denied")
    b.click("#stop")
    reply = start()
    a.fill("#reply", reply)
    a.click("#check")
    a.wait_for_selector("#confirm")
    assert a.inner_text("#code") == b.inner_text("#code")
    assert a.evaluate("calls") == 0
    print("PASS QR, matching code, no early capture")
    if fixture:

        def authorize():
            a.click("#start")
            a.wait_for_selector("#live:visible,#ended:visible")
            assert not a.is_visible("#ended"), a.inner_text("#reason")
            a.wait_for_function("pc.remoteDescription!==null")
            assert a.evaluate(
                "calls===0 && offer===null && answer===null && !document.querySelector('#qr') && !$('code').textContent"
            )
            a.evaluate("pc.testState='connected';pc.onconnectionstatechange()")
            b.evaluate("pc.testState='connected';pc.onconnectionstatechange()")
            a.wait_for_function(
                "capture && tx.sender.track && tx.sender.track.kind==='audio'"
            )
            assert a.evaluate("calls===1")
            assert b.evaluate(
                "!$('code').textContent && !$('reply').value && !location.hash"
            )

        def restart():
            response = start()
            a.fill("#reply", response)
            a.click("#check")
            a.wait_for_selector("#confirm")
            authorize()

        def stopped():
            a.wait_for_selector("#ended")
            assert a.evaluate(
                'pc.connectionState==="closed" && capture.getTracks().every(t=>t.readyState==="ended")'
            )
            b.click("#stop")
            assert b.evaluate("pc.connectionState==='closed' && !$('player').srcObject")

        authorize()
        a.click("#sync")
        assert "Audio only" in a.inner_text("#note")
        a.evaluate("window.allowSync=true")
        a.click("#sync")
        a.wait_for_function("window.uiDelay===200")
        a.evaluate("""window.source="https://www.youtube.com/watch?v=second";
          changed(42,{url:source},{url:source});
          changed(43,{url:"https://www.twitch.tv/elsewhere"});
          window.before=pc;""")
        assert a.evaluate(
            "!expired && originalURL===source && calls===1 && port!==null && tx.sender.track.enabled"
        )
        for idx in range(2):
            a.evaluate(
                """n=>{window.source='https://www.youtube.com/watch?v=third&list='+n;
              changed(42,{status:"loading",url:source},{url:source});
              window.uiDelay=null;dropPort()}""",
                idx,
            )
            assert a.evaluate("!tx.sender.track.enabled")
            a.evaluate('changed(42,{status:"complete"},{url:source})')
            a.wait_for_function("window.uiDelay===200")
            assert a.evaluate(
                "pc===before && tx.sender.track.enabled && calls===1 && !expired"
            )
        print(
            "PASS direct video change, other tab ignored, two full loads, one capture, delay restored"
        )
        a.click("#stop")
        stopped()
        assert a.evaluate("window.uiDelay===null")
        print("PASS optional sync and port release")
        print("PASS wait for connected, cleanup, audio-only permission choice and Stop")
        restart()
        a.evaluate(
            "changed(42,{url:'https://www.youtube.com/results?search_query=test'})"
        )
        stopped()
        print("PASS stop outside video pages")
        response = start()
        a.fill("#reply", response)
        a.click("#check")
        a.uncheck("#keep")
        authorize()
        a.evaluate("changed(42,{url:'https://www.youtube.com/watch?v=second'})")
        stopped()
        print("PASS opt-out stops on next video")
        restart()
        a.evaluate("pc.testState='disconnected';pc.oniceconnectionstatechange()")
        stopped()
        print("PASS disconnect ends capture (simulated state changes)")
        browser.close()
        sys.exit(0)
    a.click("#start")
    b.wait_for_selector("#live:visible,#ended:visible")
    assert not b.is_visible("#ended"), b.inner_text("#reason")
    b.click("#play")
    b.wait_for_function(
        """async()=>[... (await pc.getStats()).values()].some(x=>x.type==='inbound-rtp' && x.kind==='audio' && x.totalAudioEnergy>0)"""
    )
    assert a.evaluate("calls") == 1
    assert a.evaluate("pc.getSenders().map(s=>s.track.kind)") == ["audio"]
    print("PASS encrypted WebRTC received nonzero audio")
    a.click("#stop")
    assert a.evaluate(
        'pc.connectionState==="closed" && capture.getTracks().every(t=>t.readyState==="ended")'
    )
    print("PASS stop released capture")
    browser.close()

from playwright.sync_api import sync_playwright
from pathlib import Path
import os

with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=os.getenv("CHROMIUM") or None,
        args=["--autoplay-policy=no-user-gesture-required"],
    )
    p = b.new_page()
    p.route(
        "**/*",
        lambda r: r.fulfill(
            content_type="text/html",
            body='<video muted autoplay width="320" height="180"></video>',
        ),
    )
    p.goto("https://www.youtube.com/watch?v=fixture")
    p.evaluate("""()=>{
 window.chrome={runtime:{id:'test',onConnect:{addListener:f=>window.connect=f}}};
 const c=document.createElement('canvas');c.width=320;c.height=180;
 const ctx=c.getContext('2d');window.red=true;
 setInterval(()=>{ctx.fillStyle=red?'red':'blue';ctx.fillRect(0,0,320,180)},16);
 document.querySelector('video').srcObject=c.captureStream(60);
 }""")
    p.add_script_tag(path=str(Path(__file__).resolve().parents[1] / "Chrome/source.js"))
    p.add_script_tag(path=str(Path(__file__).resolve().parents[1] / "Chrome/delay.js"))
    p.evaluate(
        """connect({name:'bridge-video',sender:{id:'test'},postMessage:()=>{},onMessage:{addListener:f=>window.adjust=f},onDisconnect:{addListener:f=>window.stopSync=f}});adjust(200)"""
    )
    p.wait_for_selector("canvas", timeout=5000)
    print(p.evaluate("""async()=>{red=false;let start=performance.now();
 const ctx=document.querySelector('canvas').getContext('2d');
 while(ctx.getImageData(0,0,1,1).data[2]<150){
 if(performance.now()-start>1200)throw Error('timeout');
 await new Promise(requestAnimationFrame);}
 return performance.now()-start}"""))
    p.evaluate(
        """window.oldOverlay=document.querySelector('canvas');history.pushState({},'', '/watch?v=second')"""
    )
    p.wait_for_function(
        "!oldOverlay.isConnected && document.querySelector('canvas')?.style.display==='block'",
        timeout=5000,
    )
    print("PASS delay overlay refreshed on second video")
    p.evaluate("adjust(0)")
    assert p.locator("canvas").count() == 0
    p.evaluate("adjust(100)")
    p.wait_for_selector("canvas")
    p.evaluate("stopSync()")
    assert p.locator("canvas").count() == 0
    print("PASS synthetic overlay, zero delay and disconnect cleanup")
    b.close()

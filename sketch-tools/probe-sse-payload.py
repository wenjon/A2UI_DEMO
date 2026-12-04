"""订阅一次控制台 SSE，推一条模型写块的车机场景，看流里到底收到了什么。
用法：python sketch-tools/probe-sse-payload.py [场景描述]
"""
import json
import sys
import threading
import time
import urllib.request

BASE = "http://127.0.0.1:8787"
PROMPT = sys.argv[1] if len(sys.argv) > 1 else "空调调到 26 度，风量 1 档，隐藏时速表"

received = []


def listen():
    req = urllib.request.Request(f"{BASE}/stream?replay=0", headers={"Accept": "text/event-stream"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        for raw in resp:
            line = raw.decode("utf-8", "replace").strip()
            if not line.startswith("data:"):
                continue
            try:
                received.append(json.loads(line[5:].strip()))
            except json.JSONDecodeError:
                pass
            if len(received) >= 6:
                return


thread = threading.Thread(target=listen, daemon=True)
thread.start()
time.sleep(1.0)

body = json.dumps({"prompt": PROMPT, "surfaceKind": "hmi", "useModel": True}).encode()
req = urllib.request.Request(
    f"{BASE}/api/generate", data=body, headers={"Content-Type": "application/json; charset=utf-8"}
)
with urllib.request.urlopen(req, timeout=240) as resp:
    scene = json.load(resp)

print(f"生成：provider={scene['provider']} 组件={scene['componentCount']} 原型={scene.get('archetypeName')} 用时={scene.get('totalMs')}ms")
print(f"模型写的块：{(scene.get('modelScript') or '').strip()}")

push = json.dumps({"messages": scene["messages"], "title": "SSE 探针", "delayMs": 30}).encode()
req = urllib.request.Request(f"{BASE}/api/push", data=push, headers={"Content-Type": "application/json; charset=utf-8"})
with urllib.request.urlopen(req, timeout=60) as resp:
    pushed = json.load(resp)
print(f"推送：ok={pushed.get('ok')} clients={pushed.get('clients')}")

thread.join(timeout=25)
print(f"\nSSE 收到 {len(received)} 条消息：")
for item in received:
    keys = ", ".join(item.keys())
    print(f"  · {keys}")

surface = next((m for m in received if "updateComponents" in m), None)
data = next((m for m in received if "updateDataModel" in m), None)
if surface:
    components = surface["updateComponents"]["components"]
    root = components[0]
    print(f"\nroot：{root.get('component')} 组装={root.get('assembly')} 槽位={root.get('slots')}")
    names = {}
    for component in components:
        names[component.get("component")] = names.get(component.get("component"), 0) + 1
    print(f"组件类型：{names}")
    print(f"有没有时速表槽位：{'gauge' in (root.get('slots') or [])}")
if data:
    print(f"数据模型：{json.dumps(data['updateDataModel'].get('value'), ensure_ascii=False)}")

"""看 /stream 的响应头（浏览器 EventSource 需要 CORS）。"""
import http.client
import sys

host, port, path = "127.0.0.1", int(sys.argv[1] if len(sys.argv) > 1 else 8789), "/stream"
conn = http.client.HTTPConnection(host, port, timeout=4)
conn.request("GET", path, headers={"Origin": "http://127.0.0.1:5173", "Accept": "text/event-stream"})
resp = conn.getresponse()
print("status", resp.status)
for key, value in resp.getheaders():
    print(f"  {key}: {value}")
try:
    body = resp.read(200)
    print("body head:", body.decode("utf-8", "replace")[:200])
except Exception as exc:  # noqa: BLE001
    print("read 超时（正常，流不关闭）:", exc)
conn.close()

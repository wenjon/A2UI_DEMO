"""Print text nodes from a uiautomator dump (usage: python read-ui.py <ui.xml> [maxLen])."""
import re
import sys

sys.stdout.reconfigure(encoding='utf-8')
path = sys.argv[1]
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 700

xml = open(path, encoding='utf-8').read()
nodes = re.findall(r'<node\b[^>]*>', xml)
lines = []
for node in nodes:
    text = re.search(r'text="([^"]*)"', node)
    bounds = re.search(r'bounds="(\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\])"', node)
    clickable = re.search(r'clickable="([^"]*)"', node)
    if not (text and text.group(1).strip()):
        continue
    lines.append(f"{(clickable.group(1) if clickable else '-'):<5} {bounds.group(1) if bounds else '?':<24} {text.group(1)[:40]}")

print(f"节点 {len(nodes)} 个，有文字 {len(lines)} 个")
print('\n'.join(lines))
joined = ' | '.join(re.findall(r'text="([^"]+)"', xml))
print('\n--- 拼接 ---')
print(joined[:limit])

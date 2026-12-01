"""把本地游戏打包成可直接用浏览器打开的单文件试玩版。"""
from base64 import b64encode
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parent


def pack():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "game.css").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="game.css">', f"<style>{css}</style>")

    scripts = []

    def capture_script(match):
        source = (ROOT / match[1]).read_text(encoding="utf-8")
        scripts.append("<script>" + source.replace("</script", r"<\/script") + "</script>")
        return ""

    page = re.sub(r'<script defer src="([^"]+)"></script>', capture_script, page)
    page = page.replace("</body>", "\n".join(scripts) + "\n</body>")

    def embed_png(match):
        data = b64encode((ROOT / match[2]).read_bytes()).decode("ascii")
        return f'{match[1]}="data:image/png;base64,{data}"'

    page = re.sub(r'(src|href)="([^"]+\.png)"', embed_png, page)
    destination = ROOT / "战地化学.html"
    destination.write_text(page, encoding="utf-8")
    return destination


if __name__ == "__main__":
    print(pack())

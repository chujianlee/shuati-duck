# -*- coding: utf-8 -*-
"""
刷题鸭 · 本地 API 代理

作用：浏览器直连大多数 AI 接口会被 CORS（跨域）拦截，导致刷题鸭里的
      「一键生成题目」报 "Failed to fetch"。这个脚本在你本机起一个小服务，
      把请求转发给真正的 AI 接口，从而绕开浏览器的跨域限制。

启动：
    python 本地代理.py

然后：刷题鸭 → 设置 → API Endpoint 填
    http://127.0.0.1:8787/v1/chat/completions

可选环境变量：
    DASHSCOPE_API_KEY    通义千问 / 阿里云百炼 的 Key（推荐）
    OPENAI_API_KEY       OpenAI 的 Key
    UPSTREAM_ENDPOINT    上游接口地址，默认阿里云百炼兼容模式
    PORT                 监听端口，默认 8787
    TIMEOUT              超时秒数，默认 180

Windows PowerShell 示例：
    $env:DASHSCOPE_API_KEY="sk-xxxxxx"
    python 本地代理.py
"""

import json
import os
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

PORT = int(os.environ.get("PORT", "8787"))
UPSTREAM = os.environ.get(
    "UPSTREAM_ENDPOINT",
    "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
)
API_KEY = os.environ.get("DASHSCOPE_API_KEY") or os.environ.get("OPENAI_API_KEY") or ""
TIMEOUT = int(os.environ.get("TIMEOUT", "180"))


class Handler(BaseHTTPRequestHandler):
    server_version = "ShuaTiProxy/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")

    def _send(self, code, raw, ctype="application/json; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/healthz") or self.path == "/":
            self._json(200, {
                "ok": True,
                "upstream": UPSTREAM,
                "key_configured": bool(API_KEY),
                "hint": "把这个服务地址填到刷题鸭设置的 Endpoint 即可",
            })
        else:
            self._json(404, {"error": {"message": "not found"}})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else b"{}"
        except Exception as e:
            return self._json(400, {"error": {"message": "读取请求失败：%s" % e}})

        # Key 优先级：请求头 > 环境变量
        auth = (self.headers.get("Authorization") or "").strip()
        key = auth[7:].strip() if auth.lower().startswith("bearer ") else auth
        if not key:
            key = API_KEY
        if not key:
            return self._json(401, {"error": {"message":
                "缺少 API Key。请在刷题鸭「设置」里填 Key，或设置环境变量 DASHSCOPE_API_KEY 后重启本脚本。"}})

        # 允许用 X-Upstream 头临时切换上游（方便换服务商）
        upstream = (self.headers.get("X-Upstream") or "").strip() or UPSTREAM

        headers = {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
            "Accept-Encoding": "identity",  # 避免 gzip 响应未解压
        }
        req = urllib.request.Request(upstream, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                raw, code = resp.read(), resp.status
        except urllib.error.HTTPError as e:
            raw, code = e.read(), e.code
        except Exception as e:
            return self._json(502, {"error": {"message":
                "连不上上游 %s ：%s" % (upstream, e)}})

        self._send(code, raw)
        sys.stderr.write("       上游返回 HTTP %s，%d 字节\n" % (code, len(raw)))


def main():
    line = "=" * 56
    print(line)
    print("  刷题鸭 · 本地 API 代理")
    print(line)
    print("  监听地址 : http://127.0.0.1:%d" % PORT)
    print("  上游接口 : %s" % UPSTREAM)
    print("  API Key  : %s" % ("已从环境变量读取" if API_KEY else "未配置"))
    print()
    print("  下一步：打开刷题鸭 → 设置 → API Endpoint 填")
    print("    http://127.0.0.1:%d/v1/chat/completions" % PORT)
    print()
    print("  窗口保持开着，用完按 Ctrl+C 停止")
    print(line)
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    except OSError as e:
        print("\n启动失败：%s" % e)
        print("可能是 %d 端口被占用，试试：PORT=8788 python 本地代理.py" % PORT)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n已停止")

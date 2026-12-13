"""Single-origin development server. The raw node stays in its own namespace."""
import sys
sys.path.insert(0, "/var/lib/locus-jam/server")
import asyncio
import json
import os
from pathlib import Path
import pwd
import socket
import subprocess

from aiohttp import web
from cli import artifact
from gateway import Gateway, application

PORT = 17877
ROOT = Path("/var/lib/locus-jam")


def main():
    pid = int(subprocess.check_output(["docker", "inspect", "-f", "{{.State.Pid}}", "locus-jam-dev"]))
    if pid <= 1:
        raise RuntimeError("Jamixir is not running")
    abi, code = artifact(ROOT / "art")
    deployment = json.loads((ROOT / "deploy.json").read_text())
    if deployment["codeHash"] != abi["codeHash"]:
        raise ValueError("deployment mismatch")
    files = {name: (ROOT / "public" / name).read_bytes() for name in ("index.html", "main.js", "main.css")}
    user = pwd.getpwnam("locus-jam")
    listener = socket.create_server(("127.0.0.1", PORT))
    watcher = os.pidfd_open(pid)
    with open(f"/proc/{pid}/ns/net", "rb") as ns:
        os.setns(ns.fileno(), os.CLONE_NEWNET)
    os.setgroups([])
    os.setgid(user.pw_gid)
    os.setuid(user.pw_uid)
    os.chdir("/")
    gateway = Gateway(deployment["service"], abi, code)
    gateway.head()
    app = application(gateway, PORT)

    async def page(request):
        name = request.path[1:]
        if name not in files:
            name = "index.html"
        mime = {"html": "text/html", "js": "text/javascript", "css": "text/css"}
        return web.Response(body=files[name], content_type=mime[name.split(".")[-1]],
                            headers={"X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
                                     "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"})

    async def monitor(app):
        # Rebind to the replacement network namespace after a Docker restart.
        asyncio.get_running_loop().add_reader(watcher, os._exit, 1)

    app.on_startup.append(monitor)
    for route in ("/", "/send", "/assets", "/activity", "/main.js", "/main.css", "/index.html"):
        app.router.add_get(route, page)
    web.run_app(app, sock=listener, access_log=None)


if __name__ == "__main__":
    main()

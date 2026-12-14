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
from cli import artifact, read_key
from faucet import Faucet
from validators import check_peers
from native_client import _check_code, rpc
from native_client import validator_index
import time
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
    files = {name: (ROOT / "public" / name).read_bytes() for name in ("index.html", "main.js", "main.css", "minijam.ico")}
    seed,kind,profile = read_key(ROOT / "faucet-key")
    if kind!="ed25519" or profile!="dual-v1":
        raise ValueError("wrong faucet key profile")
    sender = json.loads((ROOT / "faucet-id.json").read_text())["address"]
    catalog = json.loads((ROOT / "src/catalog.json").read_text())
    dot, = [a for a in catalog["assets"] if a["key"]=="dot"]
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
    selected = 0
    checkpoint = None
    advanced = checked = 0.0
    ready = False
    faucet = Faucet(gateway, seed, dot, "/var/lib/locus-jam-claims/claims.sqlite")
    if sender != "0x"+faucet.owner.hex() or sender == catalog["issuer"]:
        raise ValueError("wrong faucet identity")
    app = application(gateway, PORT)

    writer = asyncio.Lock()

    def writable():
        now = time.monotonic()
        return ready and now-checked < 90 and now-advanced < 180

    async def health(request):
        return web.json_response(dict(service=gateway.sid, codeHash=abi["codeHash"],
                                      writable=writable(), checkpoint=checkpoint))

    async def choose_peer():
        nonlocal advanced,selected,checkpoint,checked,ready
        started = time.monotonic()
        state = await asyncio.to_thread(check_peers)
        current = state["reference"]
        if checkpoint:
            prior = checkpoint["reference"]
            if current["slot"] < prior["slot"] or (current["slot"] == prior["slot"] and
                    (current != prior or state["root"] != checkpoint["root"])):
                raise RuntimeError("inconsistent finalized checkpoint")
        token = validator_index.set(state["selected"])
        try:
            await asyncio.to_thread(_check_code,rpc,abi,gateway.sid,current["header_hash"])
        finally:
            validator_index.reset(token)
        if not checkpoint or current["slot"] > checkpoint["reference"]["slot"]:
            advanced = time.monotonic()
        if time.monotonic()-started >= 90:
            raise RuntimeError("checkpoint probe took too long")
        selected = state["selected"]
        checkpoint,checked,ready = state,started,True

    @web.middleware
    async def guard_writes(request,handler):
        validator_index.set(selected)
        if request.method != "POST" or request.path not in ("/v1/transactions","/v1/faucet"):
            return await handler(request)
        if writer.locked():
            return web.json_response({"error":"busy"}, status=409)
        async with writer:
            if not writable():
                return web.json_response({"error":"synchronizing"},status=503)
            return await handler(request)

    app.middlewares.append(guard_writes)
    app.router.add_post("/v1/faucet",faucet.claim)
    app.router.add_get("/v1/health",health)

    async def page(request):
        name = request.path[1:]
        if name not in files:
            name = "index.html"
        mime = {"html": "text/html", "js": "text/javascript", "css": "text/css", "ico": "image/x-icon"}
        return web.Response(body=files[name], content_type=mime[name.split(".")[-1]],
                            headers={"X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
                                     "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"})

    async def monitor(app):
        # Rebind to the replacement network namespace after a Docker restart.
        asyncio.get_running_loop().add_reader(watcher, os._exit, 1)

    async def track_progress(app):
        async def observe():
            nonlocal ready
            while True:
                try:
                    await choose_peer()
                except (OSError,RuntimeError,ValueError,KeyError,TypeError) as error:
                    ready = False
                    print("Read-only:",str(error)[:125] if isinstance(error,RuntimeError)
                          else type(error).__name__,flush=True)
                await asyncio.sleep(20)
        task = asyncio.create_task(observe())
        yield
        task.cancel()
        await asyncio.gather(task,return_exceptions=True)

    app.cleanup_ctx.append(track_progress)
    app.on_startup.append(monitor)
    for route in ("/", "/faucet", "/send", "/assets", "/activity", "/main.js", "/main.css", "/minijam.ico", "/index.html"):
        app.router.add_get(route, page)
    web.run_app(app, sock=listener, access_log=None)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Scientifica Local Citation & Computation Bridge Client (Zero Dependencies).
Connects to `scientifica serve` on 127.0.0.1:23119 from Jupyter, Quarto, RStudio (reticulate), or scripts.

Usage in Jupyter / Python:
    from scripts.scientifica_bridge import ScientificaBridge
    sci = ScientificaBridge()
    print(sci.search("AlphaFold"))
    print(sci.cite("jumper2021", fmt="quarto"))
    print(sci.eval("MW CuSO4·5H2O"))
"""

from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional


class ScientificaBridge:
    def __init__(self, host: str = "127.0.0.1", port: int = 23119, timeout: float = 5.0) -> None:
        self.base_url = f"http://{host}:{port}"
        self.timeout = timeout

    def _get(self, path: str) -> str:
        with urllib.request.urlopen(f"{self.base_url}{path}", timeout=self.timeout) as resp:
            return resp.read().decode("utf-8")

    def _post_json(self, path: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def health(self) -> Dict[str, Any]:
        return json.loads(self._get("/health"))

    def search(self, query: str = "", limit: int = 20) -> List[Dict[str, Any]]:
        qs = urllib.parse.urlencode({"q": query, "limit": limit})
        return json.loads(self._get(f"/api/search?{qs}")).get("items", [])

    def cite(self, key_or_id: str, style: str = "apa7", fmt: str = "formatted") -> str:
        encoded = urllib.parse.quote(key_or_id, safe="")
        qs = urllib.parse.urlencode({"style": style})
        data = json.loads(self._get(f"/api/cite/{encoded}?{qs}"))
        return str(data.get(fmt, data.get("formatted", "")))

    def export_bibtex(self) -> str:
        return self._get("/api/library.bib")

    def export_ris(self) -> str:
        return self._get("/api/library.ris")

    def export_csl_json(self) -> List[Dict[str, Any]]:
        return json.loads(self._get("/api/library.json"))

    def eval(self, query: str) -> Dict[str, Any]:
        return self._post_json("/api/eval", {"query": query})

    def audit_manuscript(self, text: str, deny: Optional[List[str]] = None) -> Dict[str, Any]:
        return self._post_json("/api/audit", {"text": text, "deny": deny or []})


def main(argv: List[str]) -> int:
    if len(argv) < 2:
        print("Usage: scientifica_bridge.py [health|search <q>|bib|csl|eval <q>] [--port 23119]")
        return 1
    port = 23119
    if "--port" in argv:
        idx = argv.index("--port")
        if idx + 1 < len(argv):
            port = int(argv[idx + 1])
            argv = argv[:idx] + argv[idx + 2 :]
    sci = ScientificaBridge(port=port)
    cmd = argv[1]
    if cmd == "health":
        print(json.dumps(sci.health(), indent=2))
    elif cmd == "search":
        q = " ".join(argv[2:])
        print(json.dumps(sci.search(q), indent=2))
    elif cmd == "bib":
        print(sci.export_bibtex(), end="")
    elif cmd == "csl":
        print(json.dumps(sci.export_csl_json(), indent=2))
    elif cmd == "eval":
        print(json.dumps(sci.eval(" ".join(argv[2:])), indent=2))
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))

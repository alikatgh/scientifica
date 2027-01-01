#!/usr/bin/env python3
"""
Scientifica Native Python SDK (Zero Dependencies — ctypes wrapper over libscientifica_core).
Calls the exact compiled Rust C-ABI engine directly in-process with zero HTTP overhead.

Build the shared library first:
    cargo build -p scientifica-core          # debug
    cargo build --release -p scientifica-core # release

Usage:
    from bindings.python.scientifica import ScientificaCore
    core = ScientificaCore()
    print(core.version())
    print(core.eval_omni("532 nm to eV"))
    print(core.contingency_2x2(18, 7, 6, 19))
    print(core.paired_bland_altman([100, 110, 120, 130], [104, 115, 126, 134]))
"""

from __future__ import annotations

import ctypes
import json
import os
import platform
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple


def _default_lib_candidates() -> List[Path]:
    env_path = os.environ.get("SCIENTIFICA_CORE_LIB")
    out: List[Path] = []
    if env_path:
        out.append(Path(env_path))
    sys_name = platform.system()
    if sys_name == "Darwin":
        names = ["libscientifica_core.dylib"]
    elif sys_name == "Windows":
        names = ["scientifica_core.dll"]
    else:
        names = ["libscientifica_core.so"]
    repo_root = Path(__file__).resolve().parents[2]
    for profile in ("release", "debug"):
        for n in names:
            out.append(repo_root / "target" / profile / n)
    return out


class ScientificaCore:
    """Thread-safe, leak-free ctypes wrapper around Scientifica's native C-ABI."""

    def __init__(self, library_path: Optional[str | Path] = None) -> None:
        chosen: Optional[Path] = Path(library_path) if library_path else None
        if chosen is None:
            for cand in _default_lib_candidates():
                if cand.is_file():
                    chosen = cand
                    break
        if chosen is None or not chosen.is_file():
            raise FileNotFoundError(
                "Could not locate libscientifica_core shared library. "
                "Build with `cargo build -p scientifica-core` or set SCIENTIFICA_CORE_LIB."
            )
        self.library_path = chosen
        self._lib = ctypes.CDLL(str(chosen))
        self._bind_signatures()

    def _bind_signatures(self) -> None:
        c_void_p = ctypes.c_void_p
        c_char_p = ctypes.c_char_p
        c_double = ctypes.c_double
        c_size_t = ctypes.c_size_t
        c_uint32 = ctypes.c_uint32
        c_uint64 = ctypes.c_uint64
        c_bool = ctypes.c_bool

        self._lib.scientifica_free_string.argtypes = [c_void_p]
        self._lib.scientifica_free_string.restype = None

        self._lib.scientifica_core_version.argtypes = []
        self._lib.scientifica_core_version.restype = c_void_p

        one_str = [
            "scientifica_eval_omni_json",
            "scientifica_welch_json",
            "scientifica_meta_json",
            "scientifica_molar_mass_json",
            "scientifica_dna_json",
            "scientifica_fdr_json",
            "scientifica_audit_bibtex_json",
            "scientifica_statcheck_json",
            "scientifica_blind_audit_json",
            "scientifica_biostats_roc_json",
            "scientifica_biostats_km_json",
            "scientifica_biostats_egger_json",
            "scientifica_biostats_mann_whitney_json",
            "scientifica_biostats_regression_json",
            "scientifica_biostats_anova_json",
            "scientifica_biostats_paired_json",
            "scientifica_pdf_extract_text_json",
            "scientifica_pdf_refs_json",
            "scientifica_pdf_stats_json",
            "scientifica_inspect_file_path_json",
            "scientifica_import_zotero_sqlite_json",
            "scientifica_verify_pdf_identity_json",
        ]
        for sym in one_str:
            fn = getattr(self._lib, sym)
            fn.argtypes = [c_char_p]
            fn.restype = c_void_p

        self._lib.scientifica_grim_json.argtypes = [c_double, c_size_t, c_uint32]
        self._lib.scientifica_grim_json.restype = c_void_p

        self._lib.scientifica_grimmer_json.argtypes = [c_double, c_double, c_size_t, c_uint32, c_uint32]
        self._lib.scientifica_grimmer_json.restype = c_void_p

        self._lib.scientifica_biostats_contingency_json.argtypes = [c_uint64, c_uint64, c_uint64, c_uint64]
        self._lib.scientifica_biostats_contingency_json.restype = c_void_p

        self._lib.scientifica_pdf_preflight_file_json.argtypes = [c_char_p, c_char_p]
        self._lib.scientifica_pdf_preflight_file_json.restype = c_void_p

        self._lib.scientifica_pdf_optimize_file_json.argtypes = [c_char_p, c_char_p, c_bool]
        self._lib.scientifica_pdf_optimize_file_json.restype = c_void_p

    def _consume_str(self, ptr: int) -> str:
        if not ptr:
            return ""
        try:
            raw = ctypes.cast(ptr, ctypes.c_char_p).value
            return raw.decode("utf-8") if raw else ""
        finally:
            self._lib.scientifica_free_string(ptr)

    def _consume_json(self, ptr: int) -> Any:
        text = self._consume_str(ptr)
        return json.loads(text) if text else None

    def version(self) -> str:
        return self._consume_str(self._lib.scientifica_core_version())

    def eval_omni(self, query: str) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_eval_omni_json(query.encode("utf-8")))

    def molar_mass(self, formula: str) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_molar_mass_json(formula.encode("utf-8")))

    def dna(self, sequence: str) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_dna_json(sequence.encode("utf-8")))

    def grim(self, mean: float, n: int, decimals: int = 2) -> Dict[str, Any]:
        if not isinstance(n, int) or n <= 0 or not isinstance(decimals, int) or decimals < 0 or decimals > 6:
            raise ValueError("grim requires integer n > 0 and 0 <= decimals <= 6")
        return self._consume_json(self._lib.scientifica_grim_json(mean, n, decimals))

    def grimmer(self, mean: float, sd: float, n: int, mean_decimals: int = 2, sd_decimals: int = 2) -> Dict[str, Any]:
        if (
            not isinstance(n, int)
            or n < 2
            or not isinstance(mean_decimals, int)
            or mean_decimals < 0
            or mean_decimals > 6
            or not isinstance(sd_decimals, int)
            or sd_decimals < 0
            or sd_decimals > 6
        ):
            raise ValueError("grimmer requires integer n >= 2 and 0 <= decimals <= 6")
        return self._consume_json(self._lib.scientifica_grimmer_json(mean, sd, n, mean_decimals, sd_decimals))

    def welch(self, a: Sequence[float], b: Sequence[float]) -> Optional[Dict[str, Any]]:
        payload = json.dumps({"a": list(a), "b": list(b)}).encode("utf-8")
        return self._consume_json(self._lib.scientifica_welch_json(payload))

    def meta_analysis(self, studies: Sequence[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_meta_json(json.dumps(list(studies)).encode("utf-8")))

    def egger_bias(self, studies: Sequence[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_biostats_egger_json(json.dumps(list(studies)).encode("utf-8")))

    def mann_whitney(self, a: Sequence[float], b: Sequence[float]) -> Optional[Dict[str, Any]]:
        payload = json.dumps({"a": list(a), "b": list(b)}).encode("utf-8")
        return self._consume_json(self._lib.scientifica_biostats_mann_whitney_json(payload))

    def regression(self, x: Sequence[float], y: Sequence[float]) -> Optional[Dict[str, Any]]:
        payload = json.dumps({"x": list(x), "y": list(y)}).encode("utf-8")
        return self._consume_json(self._lib.scientifica_biostats_regression_json(payload))

    def anova_tukey(self, groups: Sequence[Tuple[str, Sequence[float]]]) -> Optional[Dict[str, Any]]:
        payload = json.dumps([[name, list(vals)] for name, vals in groups]).encode("utf-8")
        return self._consume_json(self._lib.scientifica_biostats_anova_json(payload))

    def contingency_2x2(self, a: int, b: int, c: int, d: int) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_biostats_contingency_json(a, b, c, d))

    def paired_bland_altman(self, pre: Sequence[float], post: Sequence[float]) -> Optional[Dict[str, Any]]:
        payload = json.dumps({"pre": list(pre), "post": list(post)}).encode("utf-8")
        return self._consume_json(self._lib.scientifica_biostats_paired_json(payload))

    def roc_auc(self, pairs: Sequence[Tuple[float, bool]]) -> Optional[Dict[str, Any]]:
        payload = json.dumps([[float(s), bool(lbl)] for s, lbl in pairs]).encode("utf-8")
        return self._consume_json(self._lib.scientifica_biostats_roc_json(payload))

    def kaplan_meier(self, observations: Sequence[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_biostats_km_json(json.dumps(list(observations)).encode("utf-8")))

    def fdr(self, p_values: Sequence[float]) -> List[float]:
        return self._consume_json(self._lib.scientifica_fdr_json(json.dumps(list(p_values)).encode("utf-8")))

    def statcheck(self, text: str) -> List[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_statcheck_json(text.encode("utf-8")))

    def blind_audit(self, text: str) -> List[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_blind_audit_json(text.encode("utf-8")))

    def audit_bibtex(self, bibtex: str) -> List[str]:
        return self._consume_json(self._lib.scientifica_audit_bibtex_json(bibtex.encode("utf-8")))

    def pdf_extract_text(self, pdf_path: str | Path) -> List[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_pdf_extract_text_json(str(pdf_path).encode("utf-8")))

    def pdf_preflight(self, pdf_path: str | Path, profile: str = "general") -> Optional[Dict[str, Any]]:
        return self._consume_json(
            self._lib.scientifica_pdf_preflight_file_json(str(pdf_path).encode("utf-8"), profile.encode("utf-8"))
        )

    def pdf_refs(self, pdf_path: str | Path) -> List[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_pdf_refs_json(str(pdf_path).encode("utf-8")))

    def pdf_stats(self, pdf_path: str | Path) -> Optional[Dict[str, Any]]:
        return self._consume_json(self._lib.scientifica_pdf_stats_json(str(pdf_path).encode("utf-8")))

    def inspect_file(self, file_path: str | Path) -> Optional[Dict[str, Any]]:
        """Inspect any scientific file (.pdf, .csv, .tsv, .ipynb, .fasta, .fastq, .pdb, .cif, .sdf, .mol, .tex, .bib, .ris, .xfdf)."""
        return self._consume_json(self._lib.scientifica_inspect_file_path_json(str(file_path).encode("utf-8")))

    def import_zotero_sqlite(self, zotero_sqlite_path: str | Path) -> Optional[Dict[str, Any]]:
        """Safely import a Zotero zotero.sqlite database (read-only snapshot) into publications, collections, and PDF annotations."""
        return self._consume_json(
            self._lib.scientifica_import_zotero_sqlite_json(str(zotero_sqlite_path).encode("utf-8"))
        )

    def verify_pdf_identity(self, first_pages_text: str, title: str, doi: Optional[str] = None) -> Dict[str, Any]:
        """Verify whether extracted first-page PDF text matches an expected DOI/title ('matched' | 'mismatch' | 'needs_review')."""
        payload = json.dumps({"text": first_pages_text, "doi": doi, "title": title}).encode("utf-8")
        return self._consume_json(self._lib.scientifica_verify_pdf_identity_json(payload))

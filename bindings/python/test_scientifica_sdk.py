#!/usr/bin/env python3
"""Live end-to-end unittest for Scientifica's native Python ctypes SDK against libscientifica_core."""

import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scientifica import ScientificaCore


class TestScientificaPythonSDK(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.core = ScientificaCore()

    def test_version_and_omni_chemistry_genomics(self) -> None:
        self.assertTrue(len(self.core.version()) >= 5)
        ans = self.core.eval_omni("532 nm to eV")
        self.assertIsNotNone(ans)
        self.assertIn("2.3305", ans["headline"])
        mw = self.core.molar_mass("CuSO4·5H2O")
        self.assertIsNotNone(mw)
        self.assertAlmostEqual(mw["molar_mass_g_mol"], 249.677, places=2)
        dna = self.core.dna("ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG")
        self.assertIsNotNone(dna)
        self.assertGreater(dna["gc_percent"], 50.0)

    def test_biostats_golden_parity_via_cdylib(self) -> None:
        c2 = self.core.contingency_2x2(18, 7, 6, 19)
        self.assertIsNotNone(c2)
        self.assertAlmostEqual(c2["fisher_exact_p"], 0.0015672, places=5)
        self.assertAlmostEqual(c2["odds_ratio"], 8.14286, places=3)
        self.assertAlmostEqual(c2["risk_ratio"], 3.0, places=5)
        self.assertIsNone(self.core.contingency_2x2(0, 0, 0, 0))

        pa = self.core.paired_bland_altman(
            [100, 110, 120, 130, 140, 150, 160, 170],
            [104, 115, 126, 134, 146, 155, 166, 174],
        )
        self.assertIsNotNone(pa)
        self.assertAlmostEqual(pa["mean_diff"], 5.0, places=6)
        self.assertAlmostEqual(pa["t_stat"], 15.27525, places=3)
        self.assertAlmostEqual(pa["wilcoxon_p"], 0.013213, places=4)
        self.assertAlmostEqual(pa["ba_loa_low"], 3.1854, places=3)
        self.assertAlmostEqual(pa["ba_loa_high"], 6.8146, places=3)

        reg = self.core.regression([1, 2, 3, 4, 5, 6], [2.1, 3.9, 6.2, 8.1, 9.8, 12.2])
        self.assertIsNotNone(reg)
        self.assertAlmostEqual(reg["slope"], 2.00286, places=4)

        anova = self.core.anova_tukey([
            ("Control", [10.0, 10.5, 9.8, 10.2]),
            ("Low", [12.1, 12.5, 11.9, 12.3]),
            ("High", [16.2, 15.8, 16.5, 16.0]),
        ])
        self.assertIsNotNone(anova)
        self.assertAlmostEqual(anova["f_stat"], 454.7857, places=2)

    def test_statcheck_grim_and_blind_audit(self) -> None:
        self.assertFalse(self.core.grim(3.45, 18, 2)["pass"])
        self.assertTrue(self.core.grim(3.44, 18, 2)["pass"])
        findings = self.core.statcheck("Spurious t(20) = 1.10, p = 0.012.")
        self.assertEqual(len(findings), 1)
        leaks = self.core.blind_audit("Email alice@stanford.edu and https://github.com/lab/repo")
        self.assertGreaterEqual(len(leaks), 2)
        fdr = self.core.fdr([0.001, 0.04, 0.20, 0.80])
        self.assertAlmostEqual(fdr[0], 0.004, places=6)
        self.assertAlmostEqual(fdr[1], 0.08, places=6)


if __name__ == "__main__":
    unittest.main()

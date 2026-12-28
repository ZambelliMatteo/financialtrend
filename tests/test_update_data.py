"""Test per le funzioni di calcolo di FinancialTrend (dati sintetici, offline).

Esegui dalla cartella del progetto:
    python3 -m unittest discover -s tests -v
"""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import update_data as ft


class TestFunzioniBase(unittest.TestCase):
    def test_clamp(self):
        self.assertEqual(ft.clamp(150), 100)
        self.assertEqual(ft.clamp(-5), 0)
        self.assertEqual(ft.clamp(42), 42)

    def test_scala_lineare(self):
        self.assertAlmostEqual(ft.scala_lineare(0, -30, 30), 50)
        self.assertAlmostEqual(ft.scala_lineare(30, -30, 30), 100)
        self.assertAlmostEqual(ft.scala_lineare(-90, -30, 30), 0)
        # Scala invertita: volatilità alta -> punteggio basso
        self.assertGreater(ft.scala_lineare(10, 8, 65, 95, 5),
                           ft.scala_lineare(60, 8, 65, 95, 5))

    def test_media_mobile(self):
        self.assertEqual(ft.media_mobile([1, 2, 3, 4], 2), 3.5)
        self.assertIsNone(ft.media_mobile([1, 2], 5))

    def test_rendimento(self):
        prezzi = [100.0] * 21 + [110.0]
        self.assertAlmostEqual(ft.rendimento_pct(prezzi, 21), 10.0)
        self.assertIsNone(ft.rendimento_pct([100.0], 21))

    def test_max_drawdown(self):
        self.assertAlmostEqual(ft.max_drawdown_pct([100, 120, 90, 110]), -25.0)
        self.assertEqual(ft.max_drawdown_pct([1, 2, 3, 4]), 0.0)


class TestRSI(unittest.TestCase):
    def test_rsi_solo_salita(self):
        prezzi = [100 + i for i in range(40)]
        self.assertEqual(ft.rsi(prezzi), 100.0)

    def test_rsi_solo_discesa(self):
        prezzi = [200 - i for i in range(40)]
        self.assertLess(ft.rsi(prezzi), 5)

    def test_rsi_dati_insufficienti(self):
        self.assertIsNone(ft.rsi([1, 2, 3]))


class TestPunteggi(unittest.TestCase):
    def test_andamento_positivo_batte_negativo(self):
        su = {"1m": 5, "3m": 10, "6m": 15, "12m": 25}
        giu = {"1m": -5, "3m": -10, "6m": -15, "12m": -25}
        self.assertGreater(ft.punteggio_andamento(su), 70)
        self.assertLess(ft.punteggio_andamento(giu), 30)

    def test_stabilita(self):
        self.assertGreater(ft.punteggio_stabilita(12), 85)
        self.assertLess(ft.punteggio_stabilita(60), 20)
        self.assertEqual(ft.punteggio_stabilita(None), 50)

    def test_diversificazione(self):
        self.assertGreater(ft.punteggio_diversificazione(0.1),
                           ft.punteggio_diversificazione(0.9))

    def test_notizie(self):
        self.assertEqual(ft.punteggio_notizie(0), 50)
        self.assertGreater(ft.punteggio_notizie(0.8), 75)
        self.assertLess(ft.punteggio_notizie(-0.8), 25)

    def test_totale_pesato(self):
        sotto = {k: 80.0 for k in ft.PESI_DEFAULT}
        self.assertAlmostEqual(ft.punteggio_totale(sotto, ft.PESI_DEFAULT), 80.0)
        sotto["andamento"] = 100.0  # peso 25 su 100 -> +5 punti
        self.assertAlmostEqual(ft.punteggio_totale(sotto, ft.PESI_DEFAULT), 85.0)

    def test_pesi_sommano_100(self):
        self.assertEqual(sum(ft.PESI_DEFAULT.values()), 100)


class TestSentiment(unittest.TestCase):
    def test_positivo(self):
        self.assertGreater(ft.sentiment_testo("Apple beats estimates, record growth"), 0)

    def test_negativo(self):
        self.assertLess(ft.sentiment_testo("Shares plunge after downgrade and weak guidance"), 0)

    def test_neutro(self):
        self.assertEqual(ft.sentiment_testo("Company holds annual meeting"), 0.0)


class TestScenari(unittest.TestCase):
    def setUp(self):
        # Serie sintetica: crescita lenta con oscillazioni deterministiche
        self.prezzi = [100 * (1.0008 ** i) * (1 + 0.01 * math.sin(i / 5))
                       for i in range(300)]

    def test_struttura_e_ordine_fascia(self):
        scenari = ft.scenari_futuri(self.prezzi, mesi=6)
        self.assertEqual(scenari["mesi"], [0, 1, 2, 3, 4, 5, 6])
        for pess, base, ott in zip(scenari["pessimistico"],
                                   scenari["base"], scenari["ottimistico"]):
            self.assertLessEqual(pess, base)
            self.assertLessEqual(base, ott)

    def test_parte_dal_prezzo_attuale_e_si_allarga(self):
        scenari = ft.scenari_futuri(self.prezzi, mesi=6)
        self.assertAlmostEqual(scenari["base"][0], self.prezzi[-1], places=1)
        larghezza_1 = scenari["ottimistico"][1] - scenari["pessimistico"][1]
        larghezza_6 = scenari["ottimistico"][6] - scenari["pessimistico"][6]
        self.assertGreater(larghezza_6, larghezza_1)

    def test_dati_insufficienti(self):
        self.assertIsNone(ft.scenari_futuri([100.0] * 10))


class TestCorrelazione(unittest.TestCase):
    def test_identica_e_opposta(self):
        a = [0.01, -0.02, 0.03, 0.005, -0.01] * 10
        self.assertAlmostEqual(ft.correlazione(a, a), 1.0)
        self.assertAlmostEqual(ft.correlazione(a, [-x for x in a]), -1.0)


if __name__ == "__main__":
    unittest.main()

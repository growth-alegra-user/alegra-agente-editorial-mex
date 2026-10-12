import unittest

from workflows.radar.performance_radar import detect_opportunities


def gsc(url, query, clicks, impressions, ctr=.01, position=12):
    return {"keys": [url, query, "mex", "DESKTOP"], "clicks": clicks,
            "impressions": impressions, "ctr": ctr, "position": position}


class PerformanceRadarTests(unittest.TestCase):
    def test_detects_all_requested_opportunity_types(self):
        a = "https://blog.alegra.com/mexico/a/"
        b = "https://blog.alegra.com/mexico/b/"
        current = [
            gsc(a, "facturacion", 5, 200),
            gsc(b, "facturacion", 2, 100),
            gsc(a, "crece", 20, 80, .1, 3),
            gsc(a, "cae", 2, 70, .05, 5),
            gsc("https://blog.alegra.com/mexico/nueva/", "tema nuevo", 1, 50),
        ]
        previous = [gsc(a, "crece", 10, 60), gsc(a, "cae", 10, 90)]
        inventory = [{"link": a}]
        ga = [{"dimensionValues": [{"value": "/mexico/a/"}], "metricValues": [{"value": "30"}]}]
        kinds = {o.kind for o in detect_opportunities(inventory, current, previous, ga, ["sessions"])}
        self.assertTrue({"update", "new_content", "cannibalization", "growth", "loss"} <= kinds)

    def test_empty_sources_are_supported(self):
        self.assertEqual(detect_opportunities([], [], [], [], []), [])


if __name__ == "__main__":
    unittest.main()

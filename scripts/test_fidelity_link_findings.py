import unittest
from fidelity_link_findings import link_findings

URL = "https://example.test/portfolio"

def anchor(*fragments):
    return {"href": URL, "fragments": list(fragments)}

def page(anchors):
    return [{"page": 1, "blocks": [{"id": "synthetic", "links": anchors}]}]

def pdf(rect, target=URL, page_number=1):
    return {"target": target, "page": page_number, "rect": rect}


class Occurrences(unittest.TestCase):
    def test_missing_duplicate_same_target(self):
        a, b = (20, 30, 80, 43), (20, 65, 80, 78)
        res = link_findings(page([anchor(a), anchor(b)]), [pdf(a)])
        self.assertEqual([(r["occurrence"], r["actual"]) for r in res], [(2, 0)])

    def test_wrapped_link_and_split_font_runs(self):
        a, b = (20, 30, 80, 42), (10, 46, 52, 58)
        self.assertEqual(link_findings(page([anchor(a, b)]), [
            pdf((20, 30, 39, 42)), pdf((39, 30, 80, 42)), pdf(b)]), [])

    def test_same_target_wrong_page_or_shifted_link(self):
        a = (20, 30, 80, 43)
        for wrong in [pdf(a, page_number=2), pdf((22, 140, 81, 150)), pdf(a, "https://example.test/different")]:
            self.assertEqual(link_findings(page([anchor(a)]), [wrong])[0]["severity"], "error")

    def test_legacy_capture_does_not_claim_verification(self):
        finding = link_findings(page([{"href": URL}]), [pdf((20, 30, 80, 43))])[0]
        self.assertEqual(finding["code"], "link_occurrence_unverified")


if __name__ == "__main__":
    unittest.main()

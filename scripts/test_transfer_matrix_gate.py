import copy
import unittest
from transfer_matrix_gate import evaluate,PAIRS
m={"version":1,"strictThresholdPercent":10,"cases":[{"id":"dense","reference":"independent-fixture"}]}
dig="a"*64
artifact={"status":"ok","rendererVersion":"engine@1","artifactSha256":dig,"selectionSha256":dig,
"orderedTextSha256":dig,"pages":[[10,10],[10,10]],"links":[{"page":1,"label":"Portfolio","target":"https://example.com"}],"revision":1}
def record():
    return {"dense":{**{k:copy.deepcopy(artifact) for k in ("source","preview","export")},"raster":{
       p:[{"page":1,"changed":9,"total":100},{"page":2,"changed":0,"total":100}] for p in PAIRS}}}
class Matrix(unittest.TestCase):
    def test_exact_9_pass_10_fail_no_mean(self):
        r=record();self.assertEqual(evaluate(m,r),{"dense":[]})
        r["dense"]["raster"]["source_to_export"][1]["changed"]=10
        self.assertIn("source_to_export page 2: 10/100 changed pixels",evaluate(m,r)["dense"])
    def test_missing_case_renderer_or_reference(self):
        self.assertIn("required case evidence missing",evaluate(m,{})["dense"])
        r=record();r["dense"]["export"]["status"]="timeout"
        self.assertIn("export renderer failed or artifact/version absent",evaluate(m,r)["dense"])
        e=copy.deepcopy(m);e["cases"][0]["reference"]=None
        self.assertIn("independent reference not wired",evaluate(e,record())["dense"])
    def test_geometry_revision_text_links_and_selection(self):
        for key,new,error in [
          ("pages",[[10,10]],"page dimensions/count mismatch"),("revision",2,"preview/export revision mismatch"),
          ("orderedTextSha256","b"*64,"ordered text mismatch"),("links",[],"ordered page/link labels or targets mismatch"),
          ("selectionSha256","c"*64,"independent source and produced selection mismatch")]:
            with self.subTest(key=key):
                r=record();r["dense"]["export"][key]=new
                self.assertIn(error,evaluate(m,r)["dense"])
    def test_missing_pair_cannot_pass(self):
        r=record();del r["dense"]["raster"]["preview_to_export"]
        self.assertIn("preview_to_export: missing per-page raster",evaluate(m,r)["dense"])

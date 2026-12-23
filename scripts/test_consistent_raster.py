import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from consistent_raster import POLICY, bind_rasters, validate_policy
from fidelity_gate import compare_documents

def ref(root,path):
    return {"path":str(path.relative_to(root)),"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}

def checked(root,r):
    p=(root/r["path"]).resolve()
    if not p.is_relative_to(root) or not p.is_file() or ref(root,p)["sha256"]!=r["sha256"]:
        raise ValueError("invalid evidence")
    return p

def write(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj))
    return path

def fixture(root):
    case_dir=root/"case";case_dir.mkdir()
    repo=root/"repo";pkg=repo/"node_modules/pdfjs-dist";build=pkg/"build";build.mkdir(parents=True)
    version="6.5.438"
    write(pkg/"package.json",{"version":version})
    write(repo/"package-lock.json",{"packages":{"node_modules/pdfjs-dist":{"version":version}}})
    (build/"pdf.min.mjs").write_text("module")
    (build/"pdf.worker.min.mjs").write_text("worker")
    module=ref(pkg,build/"pdf.min.mjs")["sha256"];worker=ref(pkg,build/"pdf.worker.min.mjs")["sha256"]
    colors={};documents={}
    raster_dir=case_dir/"consistent-raster";raster_dir.mkdir()
    preview=case_dir/"preview-1.png";Image.new("RGB",(100,100),"white").save(preview)
    fixture_ref=ref(root,write(case_dir/"fixture.json",{"revision":1}))
    preview_ref=ref(root,write(case_dir/"preview.json",{"revision":1}))
    outputs=[];downloads=[]
    for label in ["reference","pdf","latex-zip","docx"]:
        pdf=case_dir/("reference.pdf" if label=="reference" else label+".pdf")
        pdf.write_bytes(b"%PDF-1.7\n"+label.encode())
        img=raster_dir/f"{label}-1.png";Image.new("RGB",(100,100),"white").save(img)
        documents[label]={"pdf":ref(root,pdf),"pages":[{"page":1,"size_pt":[75,75],"width":100,"height":100,"raster":ref(root,img)}]}
        if label!="reference":
            artifact=pdf
            if label!="pdf":artifact=case_dir/(label+".download");artifact.write_bytes(label.encode())
            ar=ref(root,artifact)
            outputs.append({"format":label,"artifact":ar,"rendered_pdf":ref(root,pdf),"revision":1})
            downloads.append({"format":label,"sha256":ar["sha256"],"revision":1})
    browser={"version":"161.0","executable_sha256":"a"*64}
    owner=ref(root,write(case_dir/"browser-evidence.json",{"browser":browser["version"],"browserExecutableSha256":browser["executable_sha256"],"revision":1,"fixtureSha256":fixture_ref["sha256"],"previewSha256":preview_ref["sha256"],"previewRasterSha256":[ref(root,preview)["sha256"]],"pages":1,"downloads":downloads}))
    policy={"policy":POLICY,"dpi":96,"rgb_tolerance":0,"browser":browser,"pdfjs":{"version":version,"module_sha256":module,"worker_sha256":worker,"assets":[{"name":"build/pdf.min.mjs","sha256":module},{"name":"build/pdf.worker.min.mjs","sha256":worker}]},"documents":documents}
    def relative(value):
        if isinstance(value,list):return [relative(x) for x in value]
        if isinstance(value,dict) and set(value)=={"path","sha256"}:return {"path":str(Path(value["path"]).relative_to("case")),"sha256":value["sha256"]}
        if isinstance(value,dict):return {k:relative(v) for k,v in value.items()}
        return value
    side=ref(root,write(raster_dir/"evidence.json",relative(policy)))
    case={"source_reference_pdf":documents["reference"]["pdf"],"saved_fixture":fixture_ref,"saved_preview":{"metadata":preview_ref,"rasters":[ref(root,preview)]},"outputs":outputs,"browser_evidence":owner,"consistent_raster":policy,"consistent_raster_evidence":side}
    return case,repo

class ConsistentRaster(unittest.TestCase):
    def test_validate_exact_proof_and_unchanged_structural_gate(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);case,repo=fixture(root)
            docs=validate_policy(root,case,checked,module_root=repo)
            structure={"raster":root/"case/preview-1.png","size":[75,75],"text":"Complete text","links":[],"images":0}
            exact=bind_rasters(root,docs,"reference",[structure],checked)
            self.assertTrue(compare_documents(exact,[structure])["passed"])
            lost={**structure,"text":"Lost"}
            self.assertFalse(compare_documents(exact,[lost])["passed"])
            self.assertEqual(exact[0]["text"],structure["text"])
    def test_policy_and_sidecar_malformed_fail_closed(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);case,repo=fixture(root)
            for mutation in (
                lambda c:c.pop("consistent_raster"),
                lambda c:c["consistent_raster"].update(rgb_tolerance=1),
                lambda c:c["consistent_raster"]["browser"].update(executable_sha256="b"*64),
                lambda c:c["consistent_raster"]["pdfjs"].update(version="wrong"),
                lambda c:c["consistent_raster"]["documents"].pop("docx"),
                lambda c:c["consistent_raster"]["documents"]["reference"].update(pdf=c["consistent_raster"]["documents"]["pdf"]["pdf"]),
                lambda c:c["consistent_raster"]["documents"]["reference"]["pages"][0].update(raster=c["saved_preview"]["rasters"][0]),
                lambda c:c["consistent_raster"]["documents"]["reference"]["pages"][0].update(width=99),
                lambda c:c["consistent_raster_evidence"].update(sha256="f"*64),
                lambda c:c["browser_evidence"].update(sha256="f"*64),
            ):
                bad=copy.deepcopy(case);mutation(bad)
                with self.assertRaises((ValueError,KeyError,TypeError)):validate_policy(root,bad,checked,module_root=repo)
    def test_raster_dimension_count_and_alpha_fail(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);case,repo=fixture(root)
            docs=validate_policy(root,case,checked,module_root=repo)
            page={"size":[75,75]}
            for bad in (
                {"pages":[]},
                {"pages":[{**docs["reference"]["pages"][0],"page":2}]},
                {"pages":[{**docs["reference"]["pages"][0],"width":99}]},
                {"pages":[{**docs["reference"]["pages"][0],"size_pt":[74,75]}]},
            ):
                with self.assertRaises(ValueError):bind_rasters(root,{"reference":bad},"reference",[page],checked)
            png=root/"case/consistent-raster/reference-1.png";Image.new("RGBA",(100,100),(255,255,255,0)).save(png)
            bad={"reference":{"pages":[{**docs["reference"]["pages"][0],"raster":ref(root,png)}]}}
            with self.assertRaises(ValueError):bind_rasters(root,bad,"reference",[page],checked)

if __name__=="__main__":unittest.main()

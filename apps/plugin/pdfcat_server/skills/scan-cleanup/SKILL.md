---
name: scan-cleanup
description: Clean up a scanned PDF: straighten, even out the light, compress, PDF/A, as a pipeline.
metadata:
  title: Scan cleanup
  title-ko: 스캔정리
  description-ko: 스캔을 바로잡고 압축해 PDF/A로
  needs: document
---
Clean up the scanned {document} with a pipeline, kept for next time.

1. Look for a pipeline named "Scan cleanup" (or "스캔 정리" when the person writes Korean) with pdfcat_list_pipelines. If there's none, make it with pdfcat_make_pipeline, its steps:
   [{"kind": "scan", "tone": true, "straight": true}, {"kind": "compress", "level": "usual"}, {"kind": "archive"}]
   (add {"kind": "ocr"} after scan if the person wants its text searchable, or if its pages have no text).
2. Run it on the document with pdfcat_run_pipeline (the result opens as a new document; the scan stays as it is).
3. Say what was done, and the new document's name and size if known.

The person's wishes, if any (OCR too, a stronger compression): {input}

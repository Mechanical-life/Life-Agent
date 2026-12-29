---
name: document_fidelity_pipeline
description: Use for PDF/Word/Excel/PPT create-edit-convert with fidelity checks. Skip plain text notes.
---

# Document fidelity pipeline

## Source-first
- Keep editable source; render pages to images and read visually for layout/tables/figures, text extraction only for wording. Never claim fidelity from extraction alone.
## Checks
- Page count, fonts embedded, table overflow, image resolution, headers/footers, TOC links, spreadsheet formulas recalculated + values spot-checked, slide overflow both themes/sizes.
- Convert roundtrip diff: numbers, dates, identifiers copied character-exact; CJK fonts and punctuation preserved.
## Deliver
- File actually delivered as attachment/link, version named, unverified surfaces stated. Golden docs per format before release.

## 轮回排查 loop
Build -> check -> fix -> recheck with evidence until pass; record defects; never report skipped check as passed.

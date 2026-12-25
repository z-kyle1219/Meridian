import json
import os
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import pymupdf


class RenderUnavailable(RuntimeError):
    pass


def render(items):
    template = """#set page(paper: "a4", margin: 18mm)
#set text(font: ("Noto Sans CJK SC", "Microsoft YaHei", "SimSun"), lang: "zh", size: 10pt)
#set par(leading: 0.65em)
#let sections = json("resume.json")
#align(center)[
  #text(size: 19pt, weight: "bold")[求职简历]
  #for item in sections.header [#linebreak() #text(item)]
]
#for (key, title) in (("education", "教育背景"), ("projects", "项目经历"), ("campus", "校园经历")) {
  if sections.at(key).len() > 0 [
    #heading(level: 2)[#title]
    #line(length: 100%, stroke: 0.5pt + luma(180))
    #for item in sections.at(key) [
      #block(below: 0.55em)[#text(item)]
    ]
  ]
}
"""
    try:
        with TemporaryDirectory(prefix="meridian-resume-") as folder:
            root = Path(folder)
            (root / "resume.typ").write_text(template, encoding="utf-8")
            sections = {key: [] for key in ("header", "education", "projects", "campus")}
            for item in items:
                section = item.section or ("header" if item.source_type == "PROFILE" else "projects")
                sections[section].append(item.text)
            (root / "resume.json").write_text(json.dumps(sections, ensure_ascii=False), encoding="utf-8")
            command = [os.getenv("MERIDIAN_TYPST_BIN", "typst"), "compile"]
            if font_dir := os.getenv("MERIDIAN_TYPST_FONT_DIR"):
                command.extend(["--font-path", str(Path(font_dir).resolve())])
            result = subprocess.run(
                [*command, "resume.typ", "resume.pdf"],
                cwd=root, capture_output=True, timeout=20, check=True,
            )
            if b"unknown font family" in result.stderr.lower() and all(
                f.encode() in result.stderr.lower()
                for f in ("noto sans cjk sc", "microsoft yahei", "simsun")
            ):
                raise RenderUnavailable()
            pdf = (root / "resume.pdf").read_bytes()
            with pymupdf.open(stream=pdf, filetype="pdf") as doc:
                return pdf, doc.page_count
    except (OSError, subprocess.SubprocessError, ValueError, RuntimeError) as exc:
        raise RenderUnavailable() from exc

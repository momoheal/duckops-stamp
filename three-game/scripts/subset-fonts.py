"""Rebuild the game's OFL font subsets from pinned upstream font releases.

Requires: Python 3, fonttools[woff], and the project's existing Node/TypeScript.
Run from three-game: python scripts/subset-fonts.py
The full upstream fonts stay in the OS temp cache, never in the game bundle.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import subprocess
import tempfile
from pathlib import Path
from urllib.request import urlopen

from fontTools import subset
from fontTools.ttLib import TTFont


GOOGLE_REV = "38f49ace70adb7c6cfa5953562eba3fd59a01cb7"
ADOBE_REV = "a4f7cf94edfb9d7ffbdfc4841de276358bd7e0f2"
GOOGLE = f"https://raw.githubusercontent.com/google/fonts/{GOOGLE_REV}/ofl"
ADOBE = f"https://raw.githubusercontent.com/adobe-fonts/source-han-sans/{ADOBE_REV}"
FONTS = [
    {
        "family": "DuckOps Numbers",
        "upstream_family": "Rajdhani Bold",
        "source_name": "Rajdhani-Bold.ttf",
        "output": "duckops-numbers.woff2",
        "url": f"{GOOGLE}/rajdhani/Rajdhani-Bold.ttf",
        "license_name": "Rajdhani-OFL.txt",
        "license_url": f"{GOOGLE}/rajdhani/OFL.txt",
        "weight": "700",
        "numeric": True,
        "source_sha256": "691470dd3286a14e9677940d0bf75796179841ba5215cbda1a2c8910a3226afd",
    },
    {
        "family": "DuckOps Display",
        "upstream_family": "ZCOOL QingKe HuangYou",
        "source_name": "ZCOOLQingKeHuangYou-Regular.ttf",
        "output": "duckops-display.woff2",
        "url": f"{GOOGLE}/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf",
        "license_name": "ZCOOL-OFL.txt",
        "license_url": f"{GOOGLE}/zcoolqingkehuangyou/OFL.txt",
        "weight": "400",
        "source_sha256": "54f0c0df4308cd74cd0f2fd3494ae054dbc4a1fd6fa7d71f4807eb4cdd8b4136",
    },
    {
        "family": "DuckOps Text SC",
        "upstream_family": "Source Han Sans CN Regular",
        "source_name": "SourceHanSansCN-Regular.otf",
        "output": "duckops-text-sc.woff2",
        "url": f"{ADOBE}/SubsetOTF/CN/SourceHanSansCN-Regular.otf",
        "license_name": "SourceHanSans-OFL.txt",
        "license_url": f"{ADOBE}/LICENSE.txt",
        "weight": "400",
        "source_sha256": "e2bc8a2e7f37474b774fff8db758681ece40bb6947a90d571bce9dd60671a8e4",
    },
]


def download(cache: Path, name: str, url: str) -> Path:
    path = cache / name
    if not path.exists():
        with urlopen(url, timeout=60) as response:
            path.write_bytes(response.read())
    return path


def source_text(root: Path, display: bool = False) -> str:
    # Parse literal/template/JSX text rather than including Chinese in comments.
    # This also handles TypeScript's escaped Unicode literals correctly.
    program = r"""
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const texts = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(tsx?|jsx?)$/.test(file)) {
      const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
          const key = node.parent && node.parent.name;
          const namedLabel = key && /^(name|short|title|label)$/.test(key.text || '');
          if (!process.env.DUCKOPS_DISPLAY_ONLY || file.includes('components') || namedLabel) texts.push(node.text);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
}
walk('src');
process.stdout.write(JSON.stringify(texts.join('')));
"""
    import os
    env = dict(os.environ)
    if display:
        env["DUCKOPS_DISPLAY_ONLY"] = "1"
    result = subprocess.run(["node", "-e", program], cwd=root, check=True, capture_output=True, env=env)
    return json.loads(result.stdout.decode("utf-8"))


def rename(font: TTFont, family: str, license_text: str, license_url: str) -> None:
    # Source Han reserves 'Source'; use project-specific names for all derivatives.
    postscript = family.replace(" ", "") + "-Subset"
    names = font["name"]
    for name_id in [1, 2, 3, 4, 6, 13, 14, 16, 17]:
        names.removeNames(nameID=name_id)
    for name_id, text in {
        1: family, 2: "Regular", 3: postscript, 4: family, 6: postscript,
        16: family, 17: "Regular", 13: license_text, 14: license_url,
    }.items():
        names.setName(text, name_id, 3, 1, 0x409)
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames = [postscript]
        cff.topDictIndex[0].FamilyName = family
        cff.topDictIndex[0].FullName = family


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "duckops-font-prep")
    args = parser.parse_args()
    root = args.root.resolve()
    output = args.output or root / "src/assets/fonts"
    output.mkdir(parents=True, exist_ok=True)
    args.cache.mkdir(parents=True, exist_ok=True)
    text = source_text(root)
    requested = set(ord(c) for c in text if not c.isspace())
    # Dynamic counters can generate every digit even when not literal in source.
    requested.update(map(ord, " 0123456789.,:+-/%¥×"))
    display_requested = set(ord(c) for c in source_text(root, display=True) if not c.isspace()) | {32}
    manifest = {"license": "SIL Open Font License 1.1", "extraction": "TypeScript literal/template/JSX text, excluding comments", "requested_characters": len(requested), "fonts": []}
    css = []
    for spec in FONTS:
        upstream = download(args.cache, spec["source_name"], spec["url"])
        source_sha256 = hashlib.sha256(upstream.read_bytes()).hexdigest()
        if source_sha256 != spec["source_sha256"]:
            raise ValueError(f"Upstream font checksum mismatch: {upstream}")
        license_path = download(args.cache, spec["license_name"], spec["license_url"])
        license_text = license_path.read_text(encoding="utf-8-sig")
        if "SIL OPEN FONT LICENSE Version 1.1" not in license_text:
            raise ValueError(f"Unexpected upstream license: {license_path}")
        (output / spec["license_name"]).write_text(license_text, encoding="utf-8")
        font = TTFont(upstream, recalcTimestamp=False)
        available = set(font.getBestCmap())
        if spec["family"] == "DuckOps Text SC":
            missing_han = sorted(c for c in requested - available if 0x4E00 <= c <= 0x9FFF)
            if missing_han:
                raise ValueError(f"Body font does not cover these source Han characters: {missing_han}")
        wanted = requested & available
        if spec["family"] == "DuckOps Display":
            wanted = display_requested & available
        if spec.get("numeric"):
            wanted = {c for c in wanted if c < 0x300}
        options = subset.Options()
        options.flavor = "woff2"
        options.hinting = False
        options.name_IDs = ["*"]
        options.name_legacy = True
        options.name_languages = ["*"]
        options.recalc_timestamp = False
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=wanted)
        subsetter.subset(font)
        rename(font, spec["family"], license_text, spec["license_url"])
        font.flavor = "woff2"
        target = output / spec["output"]
        font.save(target)
        data = target.read_bytes()
        row = {key: spec[key] for key in ["family", "upstream_family", "url", "license_url", "output", "weight"]}
        row.update({"source_sha256": source_sha256, "sha256": hashlib.sha256(data).hexdigest(), "characters": len(wanted), "bytes": len(data), "base64_bytes": 4 * math.ceil(len(data) / 3)})
        manifest["fonts"].append(row)
        css.append(f'@font-face {{\n  font-family: "{spec["family"]}";\n  src: url("./{spec["output"]}") format("woff2");\n  font-style: normal;\n  font-weight: {spec["weight"]};\n  font-display: swap;\n}}')
    manifest["total_bytes"] = sum(f["bytes"] for f in manifest["fonts"])
    manifest["total_base64_bytes"] = sum(f["base64_bytes"] for f in manifest["fonts"])
    if manifest["total_base64_bytes"] > 400_000:
        raise ValueError(f'Embedded fonts exceed 400 KB: {manifest["total_base64_bytes"]}')
    (output / "fonts.css").write_text("\n\n".join(css) + "\n", encoding="utf-8")
    (output / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()

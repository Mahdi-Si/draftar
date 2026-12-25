"""Converts the paper fonts and the MathJax fonts to WOFF2 with TrueType outlines.

Chromium embeds CFF outlines in a PDF as Type 3 fonts, so the originals cannot be used.
Run this by hand; its output in src/fonts is committed. It needs fonttools, brotli and TeX Live:

    npm pack @mathjax/mathjax-tex-font@4.1.3 @mathjax/mathjax-mhchem-font-extension@4.1.3
    python tools/fonts.py <a folder that holds both unpacked packages>
"""

import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable

OUT = Path(__file__).parent.parent / "src" / "fonts"
MAX_ERROR = 0.5  # Font units, of 1000 per em. At 10 pt this is 0.005 pt.

# The GUST licence asks for changed copies to have new names.
TEXT = {
    "lmroman10-regular": ("LP Roman", "Regular"),
    "lmroman10-italic": ("LP Roman", "Italic"),
    "lmroman10-bold": ("LP Roman", "Bold"),
    "lmroman10-bolditalic": ("LP Roman", "Bold Italic"),
    "lmromancaps10-regular": ("LP Roman Caps", "Regular"),
    "texgyretermes-regular": ("LP Termes", "Regular"),
    "texgyretermes-italic": ("LP Termes", "Italic"),
    "texgyretermes-bold": ("LP Termes", "Bold"),
    "texgyretermes-bolditalic": ("LP Termes", "Bold Italic"),
}


def to_truetype(font: TTFont) -> None:
    order = font.getGlyphOrder()
    glyph_set = font.getGlyphSet()
    glyphs = {}
    for name in order:
        pen = TTGlyphPen(glyph_set)
        glyph_set[name].draw(Cu2QuPen(pen, MAX_ERROR, reverse_direction=True))
        glyphs[name] = pen.glyph()

    font["loca"] = newTable("loca")
    font["glyf"] = glyf = newTable("glyf")
    glyf.glyphOrder = order
    glyf.glyphs = glyphs
    for name, glyph in glyphs.items():
        glyph.recalcBounds(glyf)
        font["hmtx"][name] = (font["hmtx"][name][0], getattr(glyph, "xMin", 0))

    maxp = font["maxp"]
    maxp.tableVersion = 0x00010000
    for field in (
        "maxTwilightPoints maxStorage maxFunctionDefs maxInstructionDefs maxStackElements "
        "maxSizeOfInstructions maxComponentElements maxPoints maxContours maxCompositePoints "
        "maxCompositeContours maxComponentDepth"
    ).split():
        setattr(maxp, field, 0)
    maxp.maxZones = 1

    font["gasp"] = newTable("gasp")
    font["gasp"].version = 1
    font["gasp"].gaspRange = {0xFFFF: 0x000F}  # Smooth at every size, because there are no hints.
    font["post"].formatType = 3.0
    for tag in ("CFF ", "VORG", "DSIG", "FFTM"):
        if tag in font:
            del font[tag]
    font.sfntVersion = "\000\001\000\000"


def rename(font: TTFont, family: str, style: str) -> None:
    names = font["name"]
    for name_id in (3, 16, 17, 18, 20, 21, 22):
        names.removeNames(nameID=name_id)
    full = f"{family} {style}"
    changed = {1: family, 2: style, 3: f"{full}, Draftar", 4: full, 6: full.replace(" ", "")}
    for record in list(names.names):
        if record.nameID in changed:
            names.removeNames(nameID=record.nameID)
    for name_id, text in changed.items():
        names.setName(text, name_id, 3, 1, 0x409)


def char_ids(font: TTFont) -> dict[int, int]:
    return {char: font.getGlyphID(name) for char, name in font.getBestCmap().items()}


def advances(font: TTFont) -> list[int]:
    return [font["hmtx"][name][0] for name in font.getGlyphOrder()]


def convert(source: Path, target: Path, name: tuple[str, str] | None = None) -> None:
    font = TTFont(source)
    if name:
        rename(font, *name)
    to_truetype(font)
    font.flavor = "woff2"
    font.save(target)

    before, after = TTFont(source), TTFont(target)
    assert char_ids(after) == char_ids(before), source
    assert advances(after) == advances(before), source
    for tag in ("GPOS", "GSUB", "GDEF"):  # Kerning and ligatures refer to glyphs by index.
        assert (tag in after) == (tag in before), (source, tag)
        assert tag not in before or after.reader[tag] == before.reader[tag], (source, tag)
    print(f"{target.name}: {target.stat().st_size} bytes, {len(advances(after))} glyphs")


def small_caps(source: Path, target: Path, name: tuple[str, str]) -> None:
    """Puts the small capitals on the lowercase letters. As an OpenType feature, they lose their text in a PDF."""
    font = TTFont(source)
    gsub = font["GSUB"].table
    lookups = {
        i for record in gsub.FeatureList.FeatureRecord if record.FeatureTag == "smcp" for i in record.Feature.LookupListIndex
    }
    capital = {
        small: other
        for i in lookups
        for table in gsub.LookupList.Lookup[i].SubTable
        for small, other in getattr(table, "ExtSubTable", table).mapping.items()
    }
    for table in font["cmap"].tables:
        table.cmap = {char: capital.get(glyph, glyph) for char, glyph in table.cmap.items()}
    rename(font, *name)
    to_truetype(font)
    options = subset.Options(layout_features=["kern", "mark", "mkmk", "ccmp"], name_IDs=["*"], glyph_names=False)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=font.getBestCmap())
    subsetter.subset(font)
    font.flavor = "woff2"
    font.save(target)
    print(f"{target.name}: {target.stat().st_size} bytes, {len(font.getGlyphOrder())} glyphs")


for source, name in TEXT.items():
    path = subprocess.check_output(["kpsewhich", f"{source}.otf"], text=True).strip()
    convert(Path(path), OUT / f"{'-'.join(name).replace(' ', '').lower()}.woff2", name)
termes = subprocess.check_output(["kpsewhich", "texgyretermes-regular.otf"], text=True).strip()
small_caps(Path(termes), OUT / "lptermescaps-regular.woff2", ("LP Termes Caps", "Regular"))

math = sorted(Path(sys.argv[1]).rglob("chtml/woff2/*.woff2"))
assert len(math) == 24, f"Expected the 24 fonts of both MathJax packages, found {len(math)}"
for source in math:
    convert(source, OUT / source.name)

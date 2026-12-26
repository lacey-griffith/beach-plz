#!/usr/bin/env python3
"""Check that every local file the pages ask for actually exists.

Run: python3 tools/check_pages.py

The pages build a lot of their markup inside JS template literals, so this
reads the files as text rather than parsing them as a document — it looks for
src="...", href="..." and url(...) wherever they appear, including inside
those templates. That is deliberate: the raven-drift dangle in PR #27 lived in
a template-literal comment and a CSS selector, and a document parser would
never have looked there.

Two failures (exit 1):
  - a page asks for a local file that is not in the repo
  - a page links to another page that is not in the repo

One warning (exit 0): a file in assets/ that no page mentions.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# src="x" / href="x" — the quotes are required, so JS assignments like
# `location.href = dest` are not mistaken for a reference to a file.
ATTR_RE = re.compile(
    r"""\b(?:src|href)\s*=\s*(['"])([^'"<>]+)\1""",
    re.IGNORECASE,
)
# url(x) in CSS — quotes optional there.
URL_RE = re.compile(
    r"""\burl\(\s*['"]?([^'"()<>\s]+)['"]?\s*\)""",
    re.IGNORECASE,
)


def refs_in(line):
    for m in ATTR_RE.finditer(line):
        yield m.group(2)
    for m in URL_RE.finditer(line):
        yield m.group(1)

# Things that are not a file in this repo.
SKIP_RE = re.compile(
    r"""^\s*(?:https?:|//|data:|blob:|mailto:|tel:|sms:|javascript:|\#)""",
    re.IGNORECASE,
)


def pages():
    for name in sorted(os.listdir(ROOT)):
        if name.endswith(".html"):
            yield name


def asset_files():
    out = set()
    for dirpath, _dirs, files in os.walk(os.path.join(ROOT, "assets")):
        for f in files:
            full = os.path.join(dirpath, f)
            out.add(os.path.relpath(full, ROOT).replace(os.sep, "/"))
    return out


def main():
    missing = []          # (page, line, ref)
    mentioned = set()     # repo-relative paths any page names

    for page in pages():
        path = os.path.join(ROOT, page)
        with open(path, encoding="utf-8") as fh:
            lines = fh.readlines()

        for n, line in enumerate(lines, 1):
            for ref in refs_in(line):
                if SKIP_RE.match(ref) or "${" in ref or "{{" in ref:
                    continue
                target = ref.split("?", 1)[0].split("#", 1)[0]
                if not target:
                    continue
                target = target.lstrip("/")
                mentioned.add(target)
                if not os.path.isfile(os.path.join(ROOT, target)):
                    missing.append((page, n, ref))

        # Any assets/... path named anywhere in the file counts as a mention,
        # so a deleted image still named in a comment or selector is caught
        # by the missing check above and not hidden by the unused check below.
        for m in re.finditer(r"assets/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+", "".join(lines)):
            mentioned.add(m.group(0))

    unused = sorted(asset_files() - mentioned)

    for page, n, ref in missing:
        print(f"MISSING  {page}:{n}  ->  {ref}")
    for f in unused:
        print(f"unused   {f}  (no page mentions it)")

    print()
    print(f"{len(list(pages()))} pages checked, "
          f"{len(missing)} missing, {len(unused)} unused")

    if missing:
        print("\nFAIL: a page asks for a file that is not in the repo.")
        return 1
    print("OK: every local file the pages ask for is present.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

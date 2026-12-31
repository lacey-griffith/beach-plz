#!/usr/bin/env python3
"""draw.py <in.html> <out.png>: the top of the page draw.mjs wrote, as a picture
twice the size of an iPhone's screen. Needs: pip install weasyprint pymupdf"""
import sys
import fitz
import weasyprint

page = fitz.open("pdf", weasyprint.HTML(filename=sys.argv[1]).write_pdf())[0]
page.get_pixmap(matrix=fitz.Matrix(8 / 3, 8 / 3), clip=fitz.Rect(0, 0, page.rect.width, 844 * 0.75)).save(sys.argv[2])

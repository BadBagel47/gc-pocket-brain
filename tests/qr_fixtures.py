"""Writes tests/unit/qr-fixtures.json: QR matrices made by an independent encoder
(the Python "qrcode" package, byte mode, fixed mask) for the QR generator's unit test.

Run once when the cases change:  pip install qrcode && python3 tests/qr_fixtures.py
"""
import json
from pathlib import Path
import qrcode
from qrcode.util import QRData, MODE_8BIT_BYTE, lost_point

LEVELS = {"L": qrcode.constants.ERROR_CORRECT_L, "M": qrcode.constants.ERROR_CORRECT_M,
          "Q": qrcode.constants.ERROR_CORRECT_Q, "H": qrcode.constants.ERROR_CORRECT_H}
FILLER = "Pocket Brain QR test 0123456789 "

CASES = [
    ("A", "L", 5),
    ("https://coord.info/GC1A2B3", "M", 0),
    ("Hej på dig – GC1A2B3 åäö €", "Q", 3),
    ("N 59° 51.787 E 017° 38.164", "H", 2),
    ((FILLER * 4)[:100], "H", 6),   # version 10: 16-bit byte count
    ((FILLER * 8)[:230], "L", 1),   # version 9: version information
    ((FILLER * 12)[:380], "M", 4),  # version 15
    ((FILLER * 40)[:1100], "Q", 7),  # version 32: six alignment rows, irregular spacing
]

out = []
for text, level, mask in CASES:
    q = qrcode.QRCode(error_correction=LEVELS[level], border=0, mask_pattern=mask)
    q.add_data(QRData(text.encode("utf-8"), mode=MODE_8BIT_BYTE), optimize=0)
    q.make(fit=True)
    rows = ["".join("1" if b else "0" for b in r) for r in q.get_matrix()]
    hexrows = [format(int(r + "0" * (-len(r) % 4), 2), "0%dx" % ((len(r) + 3) // 4)) for r in rows]
    out.append({"text": text, "ecc": level, "mask": mask, "version": q.version, "penalty": lost_point(q.modules), "rows": hexrows})

path = Path(__file__).resolve().parent / "unit" / "qr-fixtures.json"
path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("wrote", path, [c["version"] for c in out])

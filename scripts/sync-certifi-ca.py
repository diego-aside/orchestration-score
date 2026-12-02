#!/usr/bin/env python3
"""Sync the hatch egress CA bundle into the venv certifi bundle.

Why: yt-dlp's curl_cffi backend pins PROXY_CAINFO to certifi.where(), so it
ignores SSL_CERT_FILE. The egress proxy CA rotates (e.g. on VM restart:
2026-11-30 14:57 and again 16:54) and yt-dlp then dies with
SSL: CERTIFICATE_VERIFY_FAILED while curl still works.

This script appends only the hatch certs that are missing from the venv
certifi bundle (idempotent). Run it after a VM restart, or whenever yt-dlp
fails with CERTIFICATE_VERIFY_FAILED.

Usage: venv/bin/python scripts/sync-certifi-ca.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HATCH_CA = Path("/run/hatch/egress-tls/ca-bundle.pem")
CACERT = ROOT / "venv" / "lib" / "python3.12" / "site-packages" / "certifi" / "cacert.pem"


def main() -> int:
    if not HATCH_CA.exists():
        print(f"hatch CA bundle not found: {HATCH_CA}")
        return 1
    if not CACERT.exists():
        print(f"venv certifi bundle not found: {CACERT}")
        return 1

    hatch = HATCH_CA.read_text()
    blocks = re.findall(
        r"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", hatch, re.S
    )
    cacert = CACERT.read_text()
    missing = [b for b in blocks if b.split("\n")[1][:60] not in cacert]
    if not missing:
        print(f"already in sync ({len(blocks)} hatch certs present)")
        return 0
    with CACERT.open("a") as f:
        for block in missing:
            f.write("\n" + block + "\n")
    print(f"appended {len(missing)} cert(s) to {CACERT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

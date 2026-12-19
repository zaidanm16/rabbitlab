#!/usr/bin/env python3
"""CLI interaktif resource Linode untuk lab RabbitLab (stdlib saja)."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.linode.com/v4"
TOKEN_FILE = Path.home() / ".local/share/rabbitlab/linode-token"
BACKUP_VOLUME_ID = 19894774
BACKUP_VOLUME_LABEL = "pvc-160f34c9ac94458c"


def token():
    value = os.environ.get("LINODE_TOKEN", "").strip()
    if not value and TOKEN_FILE.exists():
        value = TOKEN_FILE.read_text().strip()
    if not value:
        raise SystemExit(f"Token Linode belum ada. Isi {TOKEN_FILE} atau export LINODE_TOKEN.")
    return value


def api(method, path, payload=None):
    headers = {"Authorization": "Bearer " + token(), "User-Agent": "rabbitlab-linode-cli"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode()
    request = urllib.request.Request(API + path, method=method, headers=headers, data=data)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")[:300]
        raise RuntimeError(f"API HTTP {error.code} {method} {path}: {detail}") from None
    except urllib.error.URLError as error:
        raise RuntimeError(f"Gagal terhubung ke API Linode: {error.reason}") from None


def safe_get(path):
    try:
        return api("GET", path)
    except RuntimeError:
        return None


def get_all(path):
    rows = []
    page = 1
    separator = "&" if "?" in path else "?"
    while True:
        data = api("GET", f"{path}{separator}page={page}&page_size=500")
        rows.extend(data.get("data", []))
        if page >= data.get("pages", 1):
            return rows
        page += 1


def is_backup(volume):
    return volume.get("id") == BACKUP_VOLUME_ID or volume.get("label") == BACKUP_VOLUME_LABEL


def load():
    return {
        "clusters": get_all("/lke/clusters"),
        "linodes": get_all("/linode/instances"),
        "volumes": get_all("/volumes"),
        "nodebalancers": get_all("/nodebalancers"),
        "account": safe_get("/account"),
    }


def volume_monthly(volumes):
    return sum(v.get("size", 0) for v in volumes) * 0.12


def print_volumes(volumes):
    if not volumes:
        print("  (tidak ada volume)")
        return
    print(f"  {'ID':<10} {'LABEL':<28} {'SIZE':>6} {'STATUS':<8} {'ATTACHED':<10} CATATAN")
    for volume in sorted(volumes, key=lambda v: (v.get("size", 0), v.get("id", 0)), reverse=True):
        note = "[BACKUP-DATA Retain]" if is_backup(volume) else ""
        attached = "-" if not volume.get("linode_id") else str(volume["linode_id"])
        print(f"  {volume['id']:<10} {str(volume.get('label', ''))[:28]:<28} {str(volume.get('size', 0)) + 'G':>6} "
              f"{volume.get('status', '-'):<8} {attached:<10} {note}")


def print_summary(data):
    clusters, linodes = data["clusters"], data["linodes"]
    volumes, nbs = data["volumes"], data["nodebalancers"]
    print("\n=== Ringkasan Linode ===")
    print(f"  Kubernetes clusters : {len(clusters)}")
    for c in clusters:
        print(f"    #{c.get('id')} {c.get('label')} ({c.get('region')}, k8s {c.get('k8s_version')}, status {c.get('status')})")
    print(f"  Linodes             : {len(linodes)}")
    for n in linodes:
        print(f"    #{n.get('id')} {n.get('label')} ({n.get('region')}, {n.get('status')})")
    print(f"  NodeBalancers       : {len(nbs)}")
    for nb in nbs:
        print(f"    #{nb.get('id')} {nb.get('label')} ({nb.get('status')})")
    print(f"  Volumes             : {len(volumes)} ({sum(v.get('size', 0) for v in volumes)} GiB, "
          f"estimasi ${volume_monthly(volumes):.2f}/bulan @ $0.12/GiB ID Jakarta)")
    print_volumes(volumes)
    account = data.get("account")
    if account:
        print(f"  Billing             : balance={account.get('balance')} unvoiced={account.get('balance_uninvoiced')}")
    else:
        print("  Billing             : cek Cloud Manager -> Billing (token tanpa akses account)")
    print()


def delete_volumes(volumes, require_word="DELETE"):
    if not volumes:
        print("Tidak ada volume yang dipilih.")
        return
    print("\nVolume yang akan dihapus permanen:")
    print_volumes(volumes)
    print(f"Total: {len(volumes)} volume, {sum(v.get('size', 0) for v in volumes)} GiB, "
          f"hemat estimasi ${volume_monthly(volumes):.2f}/bulan.")
    answer = input(f"Ketik {require_word} untuk konfirmasi (kosong = batal): ").strip()
    if answer != require_word:
        print("Dibatalkan.")
        return
    for volume in volumes:
        try:
            api("DELETE", f"/volumes/{volume['id']}")
            print(f"  dihapus #{volume['id']} {volume.get('label')}")
        except RuntimeError as error:
            print(f"  GAGAL #{volume['id']}: {error}")


def unattached_volumes(data):
    return [v for v in data["volumes"] if not v.get("linode_id") and v.get("status") == "active"]


def fzf_available():
    return bool(shutil.which("fzf")) and sys.stdin.isatty() and sys.stdout.isatty()


def fzf_pick(options, prompt, header=None, multi=False):
    args = ["fzf", "--height=60%", "--layout=reverse", "--prompt", prompt + " ",
            "--pointer=>", "--info=inline", "--no-mouse"]
    if header:
        args += ["--header", header]
    if multi:
        args += ["--multi", "--marker=*", "--bind", "ctrl-a:select-all,ctrl-d:deselect-all"]
    process = subprocess.run(args, input="\n".join(options) + "\n", text=True, capture_output=True)
    if process.returncode != 0:
        return [] if multi else None
    lines = [line for line in process.stdout.splitlines() if line]
    return lines if multi else (lines[0] if lines else None)


def volume_option(volume):
    note = "[BACKUP-DATA Retain]" if is_backup(volume) else ""
    attached = "-" if not volume.get("linode_id") else str(volume["linode_id"])
    return f"{volume['id']:<10} {str(volume.get('label', ''))[:28]:<28} {str(volume.get('size', 0)) + 'G':>6} " \
           f"{volume.get('status', '-'):<8} {attached:<10} {note}"


def choose_volumes_fzf(volumes):
    options = [volume_option(v) for v in sorted(volumes, key=lambda v: (v.get("size", 0), v.get("id", 0)), reverse=True)]
    picked = fzf_pick(options, "Pilih volume>",
                      "TAB=pilih banyak  Ctrl-A=semua  Enter=lanjut  Esc=batal", multi=True)
    ids = set()
    for line in picked:
        first = line.strip().split()[0]
        if first.isdigit():
            ids.add(int(first))
    return [v for v in volumes if v["id"] in ids]


def interactive_fzf():
    print("Linode Lab CLI (fzf) — token dibaca dari LINODE_TOKEN / ~/.local/share/rabbitlab/linode-token")
    actions = [
        "Ringkasan resource + billing",
        "Daftar semua resource",
        "Pilih & hapus volume Unattached (multi-select)",
        "Hapus semua volume Unattached KECUALI backup-data",
        "Hapus semua volume Unattached TERMASUK backup-data",
        "Keluar",
    ]
    while True:
        try:
            choice = fzf_pick(actions, "Aksi>", "Esc=batal/keluar")
            if choice is None or choice == "Keluar":
                return
            if choice.startswith("Ringkasan"):
                print_summary(load())
            elif choice.startswith("Daftar"):
                print_summary(load())
            elif choice.startswith("Pilih & hapus"):
                data = load()
                unattached = unattached_volumes(data)
                if not unattached:
                    print("Tidak ada volume Unattached.")
                    continue
                chosen = choose_volumes_fzf(unattached)
                if not chosen:
                    print("Tidak ada volume dipilih.")
                    continue
                has_backup = any(is_backup(v) for v in chosen)
                delete_volumes(chosen, "DELETE-BACKUP" if has_backup else "DELETE")
            elif choice.startswith("Hapus semua volume Unattached KECUALI"):
                delete_volumes([v for v in unattached_volumes(load()) if not is_backup(v)])
            elif choice.startswith("Hapus semua volume Unattached TERMASUK"):
                delete_volumes(unattached_volumes(load()), "DELETE-BACKUP")
        except RuntimeError as error:
            print(f"ERROR: {error}")
        except KeyboardInterrupt:
            print("\nKeluar.")
            return


def interactive_numbered():
    print("Linode Lab CLI (fzf tidak tersedia / bukan terminal) — token dibaca dari LINODE_TOKEN / ~/.local/share/rabbitlab/linode-token")
    while True:
        print("""
1) Ringkasan resource + billing
2) Daftar semua resource (clusters, linodes, volumes, nodebalancers)
3) Hapus volume Unattached KECUALI backup-data (bulk)
4) Hapus volume Unattached pilih ID (bulk)
5) Hapus volume Unattached TERMASUK backup-data (bulk)
r) Refresh data
q) Keluar
""")
        choice = input("Pilih [1-5/r/q]: ").strip().lower()
        try:
            if choice in ("q", "quit", "exit", "0"):
                return
            if choice in ("", "r", "1", "2"):
                data = load()
                print_summary(data)
                if choice == "2":
                    print("  Cluster:", [(c.get("id"), c.get("label")) for c in data["clusters"]])
                    print("  Linode :", [(n.get("id"), n.get("label")) for n in data["linodes"]])
                continue
            data = load()
            unattached = unattached_volumes(data)
            if choice == "3":
                delete_volumes([v for v in unattached if not is_backup(v)])
            elif choice == "4":
                print_volumes(unattached)
                raw = input("ID volume dipisah koma (mis. 19893057,19893058): ").strip()
                wanted = {int(x) for x in raw.replace(",", " ").split() if x.isdigit()}
                chosen = [v for v in unattached if v["id"] in wanted]
                if not chosen:
                    print("ID tidak ditemukan di daftar volume unattached.")
                    continue
                has_backup = any(is_backup(v) for v in chosen)
                delete_volumes(chosen, "DELETE-BACKUP" if has_backup else "DELETE")
            elif choice == "5":
                delete_volumes(unattached, "DELETE-BACKUP")
            else:
                print("Pilihan tidak dikenal.")
        except RuntimeError as error:
            print(f"ERROR: {error}")
        except KeyboardInterrupt:
            print("\nKeluar.")
            return


def interactive():
    if fzf_available():
        interactive_fzf()
    else:
        interactive_numbered()


def main():
    parser = argparse.ArgumentParser(description="CLI interaktif resource Linode RabbitLab")
    parser.add_argument("--summary", action="store_true", help="tampilkan ringkasan lalu keluar (read-only)")
    parser.add_argument("--list", action="store_true", help="tampilkan ringkasan detail lalu keluar (read-only)")
    args = parser.parse_args()
    if args.summary or args.list:
        data = load()
        print_summary(data)
        return
    interactive()


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        raise SystemExit(f"ERROR: {error}")

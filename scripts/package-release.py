"""Create and verify the unsigned Windows download after portable acceptance."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
dist = Path(sys.argv[1]).resolve()
version = json.loads((root / "package.json").read_text(encoding="utf8"))["version"]
exe = dist / f"Luce-{version}-x64.exe"
payload = dist / "win-unpacked"
release = dist / "release"
release.mkdir(exist_ok=True)
archive = release / f"Luce-{version}-Windows-x64.zip"


def digest(stream):
    result = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        result.update(block)
    return result.hexdigest()


def file_hash(file):
    with file.open("rb") as stream:
        return digest(stream)


members = {exe.name: exe}
for name in ("LICENSE", "ASSETS.md", "THIRD-PARTY.md", "RELEASE-NOTES.md"):
    members[name] = root / name
for name in ("LICENSE.electron.txt", "LICENSES.chromium.html",
             "resources/licenses/electron-LICENSE.txt", "resources/licenses/image-size-LICENSE.txt",
             "resources/licenses/NSIS-COPYING.txt", "resources/pdf/licenses/LICENSE",
             "resources/pdf/licenses/LICENSE.pdfium"):
    members["notices/" + name] = payload / name
for path in members.values():
    if not path.is_file() or not path.stat().st_size:
        raise ValueError("Missing release input: " + path.name)
exe_hash = file_hash(exe)
inner_sums = f"{exe_hash}  {exe.name}\n"
with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
    for name, path in members.items():
        bundle.write(path, name)
    bundle.writestr("SHA256SUMS.txt", inner_sums)
with zipfile.ZipFile(archive) as bundle:
    if set(bundle.namelist()) != set(members) | {"SHA256SUMS.txt"}:
        raise ValueError("Unexpected release files")
    for name, source in members.items():
        with bundle.open(name) as stream:
            if digest(stream) != file_hash(source):
                raise ValueError("Release file differs: " + name)
(release / "SHA256SUMS.txt").write_bytes(
    (inner_sums + f"{file_hash(archive)}  {archive.name}\n").encode("ascii"))
print("Verified archive and checksums:", archive.name)

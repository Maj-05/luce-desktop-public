"""Offline feasibility prototype. The Electron build does not include this module."""
import io
import os
import stat
import struct
import zipfile
from pathlib import Path
from xml.parsers import expat

FILE_LIMIT = 2 * 1024 * 1024
XML_LIMIT = 512 * 1024
TEXT_LIMIT = 12000
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main "
CT = "http://schemas.openxmlformats.org/package/2006/content-types "
DOC_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"


def reject(*_):
    raise ValueError("Unsupported or oversized document")


def parse_xml(data, start, end, characters):
    parser = expat.ParserCreate(namespace_separator=" ")
    parser.StartDoctypeDeclHandler = reject
    parser.ExternalEntityRefHandler = reject
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = characters
    parser.Parse(data, True)


def preview_bytes(data):
    # Check central-directory bounds before ZipFile allocates entry objects.
    if not 22 <= len(data) <= FILE_LIMIT or data[-22:-18] != b"PK\x05\x06":
        reject()
    disk, central_disk, count, total, size, offset, comment = struct.unpack_from("<4H2IH", data, len(data)-18)
    if disk or central_disk or comment or count != total or not 1 <= count <= 128:
        reject()
    if size > 65536 or offset + size != len(data)-22:
        reject()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        items = archive.infolist()
        names = {item.filename.casefold() for item in items}
        if len(names) != count or len(items) != count or sum(i.file_size for i in items) > 8*1024*1024:
            reject()
        for item in items:
            if item.flag_bits & (1 | 64) or item.compress_type not in (0, 8):
                reject()
            if item.filename.casefold().endswith("vbaproject.bin"):
                reject()
        def read_part(name):
            info = archive.getinfo(name)
            if info.file_size > XML_LIMIT:
                reject()
            return archive.read(info)
        manifest = read_part("[Content_Types].xml")
        document = read_part("word/document.xml")

    matches = []
    def content_type(name, attrs):
        if name == CT+"Override" and attrs.get("PartName") == "/word/document.xml":
            matches.append(attrs.get("ContentType"))
    parse_xml(manifest, content_type, lambda _: None, lambda _: None)
    if matches != [DOC_TYPE]:
        reject()

    stack, output = [], []
    length = 0
    paragraph = (W+"document", W+"body", W+"p")
    text_path = paragraph + (W+"r", W+"t")
    def append(value):
        nonlocal length
        length += len(value)
        if length > TEXT_LIMIT:
            reject()
        output.append(value)
    def start(name, attrs):
        if len(stack) >= 64 or (not stack and name != W+"document"):
            reject()
        # Reject explicit hidden formatting instead of sending concealed text.
        if name in (W+"vanish", W+"webHidden", W+"specVanish"):
            reject()
        stack.append(name)
    def end(name):
        if tuple(stack) == paragraph:
            append("\n")
        stack.pop()
    def chars(value):
        if tuple(stack) == text_path:
            append(value)
    parse_xml(document, start, end, chars)
    text = "".join(output).rstrip("\n")
    if not text.strip():
        reject()
    return text


def preview_selected(path):
    path = Path(path)
    if path.suffix.lower() != ".docx" or str(path).startswith(("//", "\\\\")):
        reject()
    initial = path.lstat()
    if not stat.S_ISREG(initial.st_mode) or initial.st_size > FILE_LIMIT:
        reject()
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        actual = os.fstat(stream.fileno())
        if not os.path.samestat(initial, actual) or not stat.S_ISREG(actual.st_mode):
            reject()
        return preview_bytes(stream.read(FILE_LIMIT+1))


def confirm_preview(text, destination, confirm, send):
    """Trusted caller supplies a frozen preview and destination, never a document path."""
    if confirm(destination, text) is True:
        return send(destination, text)

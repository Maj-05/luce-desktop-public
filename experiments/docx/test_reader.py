import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.parsers.expat import ExpatError
from reader import CT, DOC_TYPE, FILE_LIMIT, TEXT_LIMIT, W, confirm_preview, preview_bytes, preview_selected


def package(text="Hello &amp; 世界", extra=(), prefix="", content_type=DOC_TYPE):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", f'<Types xmlns="{CT.strip()}"><Override PartName="/word/document.xml" ContentType="{content_type}"/></Types>')
        archive.writestr("word/document.xml", prefix + f'<w:document xmlns:w="{W.strip()}"><w:body><w:p><w:r><w:t>{text}</w:t></w:r></w:p></w:body></w:document>')
        for name, value in extra:
            archive.writestr(name, value)
    return buffer.getvalue()


class ReaderTest(unittest.TestCase):
    def test_selected_snapshot_and_confirmation(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "sample.docx")
            path.write_bytes(package(extra=[("word/comments.xml", "private comment"), ("word/_rels/document.xml.rels", "outside target")]))
            text = preview_selected(path)
            self.assertEqual(text, "Hello & 世界")
            path.write_bytes(package("replacement"))
            sent = []
            def send(target, body):
                sent.append((target, body))
            def approve(target, body):
                self.assertEqual((target, body), ("mock", text))
                return True
            confirm_preview(text, "mock", lambda *_: False, send)
            self.assertEqual(sent, [])
            confirm_preview(text, "mock", approve, send)
            self.assertEqual(sent, [("mock", "Hello & 世界")])

    def test_limits_and_rejections(self):
        for data in (b"wrong format", bytes(FILE_LIMIT+1), package("a"*TEXT_LIMIT+"b"),
                     package("a"*530000), package(extra=[(str(i),"") for i in range(128)]),
                     package(prefix='<!DOCTYPE doc>'), package(text="<broken>"),
                     package(extra=[("word/vbaProject.bin","fixture")]), package(content_type="macro-enabled")):
            with self.assertRaises((ValueError, ExpatError, zipfile.BadZipFile)):
                preview_bytes(data)
        encrypted = bytearray(package())
        central = encrypted.index(b"PK\x01\x02")
        encrypted[central+8] |= 1
        with self.assertRaises(ValueError):
            preview_bytes(encrypted)

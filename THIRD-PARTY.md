# 第三方声明与测试样本

`LICENSE` 中的 MIT 授权涵盖本项目原创程序和脚本。角色图集和空白模板的范围见 [ASSETS.md](ASSETS.md)。第三方代码、二进制及第三方素材继续适用各自权利人的条款。

Windows 便携程序的解包目录包含以下原始声明。下载 ZIP 的 notices 目录另附这些声明，便于阅读。

| 部件 | 解包目录中的声明 |
| --- | --- |
| Electron 45.6.0 | LICENSE.electron.txt、resources/licenses/electron-LICENSE.txt |
| Chromium 及所列第三方组件 | LICENSES.chromium.html |
| image-size 2.3.0 | resources/licenses/image-size-LICENSE.txt |
| @embedpdf/pdfium 2.15.1、PDFium | resources/pdf/licenses/LICENSE、resources/pdf/licenses/LICENSE.pdfium |
| NSIS 启动器 | resources/licenses/NSIS-COPYING.txt 来自本版构建所用的上游发行件，包含压缩组件的单独条款 |

electron-builder 26.18.0 用于构建。npm 锁文件固定依赖，保留上游包的许可声明。[NSIS 组件许可](https://nsis.sourceforge.io/License)

测试中的单像素 PNG 为程序生成的色块，JPEG 与 WebP 格式标记为合成字节。PDF 测试使用生成的文字、图形和空白页；加密样本由空白页生成，使用专用测试口令。测试样本不包含用户的聊天、选区截图、照片或真实文档。测试目录不随便携程序分发。

## Local DOCX reader

The packaged reader includes the following pinned dependencies under resources/docx/node_modules. Upstream license texts and package documentation accompany the respective modules.

- sax 1.6.1 — BlueOak-1.0.0
- unzipper 0.12.5 — MIT
- bluebird 3.7.2 — MIT
- duplexer2 0.1.4 — BSD-3-Clause
- readable-stream 2.3.8 — MIT
- core-util-is 1.0.3 — MIT
- inherits 2.0.4 — ISC
- isarray 1.0.0 — MIT
- process-nextick-args 2.0.1 — MIT
- safe-buffer 5.1.2 — MIT
- string_decoder 1.1.1 — MIT
- util-deprecate 1.0.2 — MIT
- fs-extra 11.3.1 — MIT
- graceful-fs 4.2.12 — BlueOak-1.0.0
- jsonfile 6.2.1 — MIT
- universalify 2.0.1 — MIT
- node-int64 0.4.0 — MIT

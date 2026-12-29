# vendor/

Third-party browser libraries, served from this site instead of public CDNs so that every
script runs from the site's own origin (CSP `script-src 'self'`) and cannot change underneath
the site. File names carry the version; a new version is a new file name, so browsers never
mix cached copies.

| File | Package | Source | License |
| --- | --- | --- | --- |
| `xlsx-0.20.3.full.min.js` | SheetJS CE 0.20.3 | `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` → `dist/xlsx.full.min.js` (SheetJS no longer publishes to npm) | Apache-2.0 |
| `exceljs-4.4.0.min.js` | exceljs 4.4.0 | npm `exceljs@4.4.0` → `dist/exceljs.min.js` | MIT |
| `pdf-3.11.174.min.js`, `pdf.worker-3.11.174.min.js` | pdfjs-dist 3.11.174 | npm `pdfjs-dist@3.11.174` → `build/` | Apache-2.0 |
| `pdf-lib-cantoo-2.11.1.min.js` | @cantoo/pdf-lib 2.11.1 (maintained pdf-lib fork; opens PDFs that restrict editing, which pdf-lib 1.17.1 cannot) | npm `@cantoo/pdf-lib@2.11.1` → `dist/pdf-lib.min.js` | MIT |
| `avif-enc-2.1.1.js`, `avif-enc-2.1.1.wasm` | @jsquash/avif 2.1.1 (libavif, libaom) | npm `@jsquash/avif@2.1.1` → `codec/enc/avif_enc.js`, `avif_enc.wasm` (single-thread build; loaded only by `safety-image-worker.mjs`) | Apache-2.0; libavif and libaom BSD-2-Clause |
| `qrcode-generator-1.4.4.js` | qrcode-generator 1.4.4 | npm `qrcode-generator@1.4.4` → `qrcode.js` (loaded only when the 신규자 신청 주소 panel opens) | MIT |
| `pptxgen-4.0.0.bundle.js` | pptxgenjs 4.0.0 | npm `pptxgenjs@4.0.0` → `dist/pptxgen.bundle.js` | MIT |

SHA-256 (check with `sha256sum vendor/*.js vendor/*.wasm`):

```
c6805e62cae5c1b9870fcc0448437da9e4edfc58c3da264af52361281082c63c  avif-enc-2.1.1.js
d9f2a95164362af48558d176e619becfd49dd97b50b86c679b47100860522b3d  avif-enc-2.1.1.wasm
7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9  exceljs-4.4.0.min.js
5b5799e6f8c680663207ac5b42ee14eed2a406fa7af48f50c154f0c0b1566946  pdf-3.11.174.min.js
2294a0bb8742d8948ae2d49a60cb6a3600c0b5deae6de198e57fb368d1b79ba9  pdf-lib-cantoo-2.11.1.min.js
feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b  pdf.worker-3.11.174.min.js
ab17e9c619b099cee283f0b5010c846585976a1e3d81b841153dc86bbc52cf51  pptxgen-4.0.0.bundle.js
18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780  qrcode-generator-1.4.4.js
cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41  xlsx-0.20.3.full.min.js
```

SheetJS 0.18.5 (the previous cdnjs build) had known issues fixed in 0.19.3 (prototype pollution
when reading a crafted file, CVE-2023-30533) and 0.20.2 (ReDoS, CVE-2024-22363).
`qa/xlsx-upgrade-parity.mjs` checks that 0.20.3 reads and writes what the site uses identically.
The roster import no longer passes `cellNF:true`: in 0.20.3 that option makes `sheet_to_json`
turn a text cell in a date-formatted column into an Invalid Date. The roster code never reads `cell.z`.

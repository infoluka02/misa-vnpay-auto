#!/usr/bin/env node
/**
 * Zero-dependency CRX3 & GitHub Pages Release Builder for MISA VNPay Auto.
 * Generates:
 *  - dist/misa-vnpay-auto.zip      (Unpacked extension archive)
 *  - dist/misa-vnpay-auto.crx      (Signed Chrome/Edge CRX3 package)
 *  - dist/updates.xml              (Chrome/Edge auto-update XML manifest)
 *  - dist/version.json             (In-extension online update checker metadata)
 *  - dist/install-policy.reg       (Windows Enterprise Policy installer for Chrome & Edge)
 *  - dist/uninstall-policy.reg     (Windows Enterprise Policy remover)
 *  - dist/update-local.bat         (1-click Windows updater for unpacked installs)
 *  - dist/index.html               (Download & status portal on GitHub Pages)
 *  - dist/.nojekyll
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const BASE_URL = (process.env.PAGES_BASE_URL || 'https://infoluka02.github.io/misa-vnpay-auto').replace(/\/+$/, '');

const EXTENSION_FILES = [
  'manifest.json',
  'background.js',
  'page-hook.js',
  'solver.js',
  'telemetry.js',
  'xlsx-lite.js',
  'misa-reader.js',
  'auto-editor.js',
  'batch-runner.js',
  'recorder.js',
  'content.js',
  'styles.css'
];

// ---------- Pure-JS CRC32 + ZIP Builder (DEFLATE) ----------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const rawBuf = entry.data;
    const compBuf = zlib.deflateRawSync(rawBuf, { level: 9 });
    const crc = crc32(rawBuf);

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed 2.0
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(8, 8); // compression method: DEFLATE
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compBuf);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(8, 10); // DEFLATE
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);

  // End of Central Directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// ---------- Protobuf & CRX3 Packer ----------
function encodeVarint(value) {
  const bytes = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeLengthDelimited(fieldNumber, payloadBuf) {
  const tag = encodeVarint((fieldNumber << 3) | 2);
  const len = encodeVarint(payloadBuf.length);
  return Buffer.concat([tag, len, payloadBuf]);
}

function deriveExtensionId(spkiDer) {
  const digest = crypto.createHash('sha256').update(spkiDer).digest();
  const crxIdBytes = digest.subarray(0, 16);
  let id = '';
  for (const byte of crxIdBytes) {
    id += String.fromCharCode(97 + ((byte >> 4) & 0x0f));
    id += String.fromCharCode(97 + (byte & 0x0f));
  }
  return { extensionId: id, crxIdBytes };
}

function buildCrx3(zipBuffer, privateKeyPem) {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const publicKey = crypto.createPublicKey(privateKey);
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });

  const { extensionId, crxIdBytes } = deriveExtensionId(spkiDer);

  // SignedData { optional bytes crx_id = 1; }
  const signedHeaderData = encodeLengthDelimited(1, crxIdBytes);

  // Signature over: "CRX3 SignedData\0" + uint32LE(signedHeaderData.length) + signedHeaderData + zipBuffer
  const prefix = Buffer.from('CRX3 SignedData\x00', 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(signedHeaderData.length, 0);

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(prefix);
  signer.update(lenBuf);
  signer.update(signedHeaderData);
  signer.update(zipBuffer);
  const signature = signer.sign(privateKey);

  // AsymmetricKeyProof { optional bytes public_key = 1; optional bytes signature = 2; }
  const proof = Buffer.concat([
    encodeLengthDelimited(1, spkiDer),
    encodeLengthDelimited(2, signature)
  ]);

  // CrxFileHeader { repeated AsymmetricKeyProof sha256_with_rsa = 2; optional bytes signed_header_data = 10000; }
  const crxFileHeader = Buffer.concat([
    encodeLengthDelimited(2, proof),
    encodeLengthDelimited(10000, signedHeaderData)
  ]);

  const magic = Buffer.from('Cr24', 'ascii');
  const versionBuf = Buffer.alloc(4);
  versionBuf.writeUInt32LE(3, 0);
  const headerLenBuf = Buffer.alloc(4);
  headerLenBuf.writeUInt32LE(crxFileHeader.length, 0);

  return {
    extensionId,
    crxBuffer: Buffer.concat([magic, versionBuf, headerLenBuf, crxFileHeader, zipBuffer])
  };
}

function loadPrivateKeyPem() {
  const envKey = (process.env.CRX_PRIVATE_KEY || '').trim();
  if (envKey) {
    // Support both raw PEM and base64-encoded PEM in GitHub Secrets
    if (envKey.includes('BEGIN')) return envKey;
    return Buffer.from(envKey, 'base64').toString('utf8');
  }
  const parentKeyPath = path.join(ROOT, '..', 'misa-vnpay-auto.crx-key.pem');
  if (fs.existsSync(parentKeyPath)) {
    return fs.readFileSync(parentKeyPath, 'utf8');
  }
  const localKeyPath = path.join(ROOT, '.crx-key.pem');
  if (fs.existsSync(localKeyPath)) {
    return fs.readFileSync(localKeyPath, 'utf8');
  }
  throw new Error('Missing CRX_PRIVATE_KEY env var or ../misa-vnpay-auto.crx-key.pem signing key.');
}

// ---------- Main Build ----------
function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const version = manifest.version;
  const releasedAt = new Date().toISOString();

  const errorWebhookUrl = String(process.env.ERROR_WEBHOOK_URL || '').trim();
  const hasWebhook =
    /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/i.test(errorWebhookUrl) ||
    /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev(?:\/.*)?$/i.test(errorWebhookUrl);

  const entries = EXTENSION_FILES.map((file) => {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) {
      throw new Error(`Required extension file missing: ${file}`);
    }
    let data = fs.readFileSync(full);
    if (file === 'telemetry.js' && hasWebhook) {
      const injected = data.toString('utf8').replace('__MVNP_ERROR_WEBHOOK_URL__', errorWebhookUrl);
      data = Buffer.from(injected, 'utf8');
    }
    return { name: file, data };
  });

  const zipBuffer = buildZip(entries);
  const privateKeyPem = loadPrivateKeyPem();
  const { extensionId, crxBuffer } = buildCrx3(zipBuffer, privateKeyPem);

  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(path.join(DIST, 'misa-vnpay-auto.zip'), zipBuffer);
  fs.writeFileSync(path.join(DIST, 'misa-vnpay-auto.crx'), crxBuffer);
  fs.writeFileSync(path.join(DIST, '.nojekyll'), '');

  const crxUrl = `${BASE_URL}/misa-vnpay-auto.crx`;
  const zipUrl = `${BASE_URL}/misa-vnpay-auto.zip`;
  const updatesXmlUrl = `${BASE_URL}/updates.xml`;

  const crxSha256 = crypto.createHash('sha256').update(crxBuffer).digest('hex');
  const zipSha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');

  // 1. updates.xml (Chrome & Edge auto-update protocol)
  const updatesXml = [
    `<?xml version='1.0' encoding='UTF-8'?>`,
    `<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>`,
    `  <app appid='${extensionId}' status='ok'>`,
    `    <updatecheck codebase='${crxUrl}' version='${version}' hash_sha256='${crxSha256}' />`,
    `  </app>`,
    `</gupdate>`,
    ''
  ].join('\n');
  fs.writeFileSync(path.join(DIST, 'updates.xml'), updatesXml, 'utf8');

  // 2. version.json (checked live by the extension UI)
  const versionMeta = {
    name: manifest.name,
    version,
    extensionId,
    releasedAt,
    pageUrl: `${BASE_URL}/`,
    zipUrl,
    zipSha256,
    crxUrl,
    crxSha256,
    updatesXmlUrl
  };
  fs.writeFileSync(path.join(DIST, 'version.json'), JSON.stringify(versionMeta, null, 2) + '\n', 'utf8');

  // 3. Windows Registry policy files (Chrome + Edge enterprise auto-update)
  const installReg = [
    'Windows Registry Editor Version 5.00',
    '',
    '; Tự động cài đặt & cập nhật online MISA VNPay Auto từ GitHub Pages',
    '; Lưu ý: Trên Windows không join Domain, chính sách hoạt động trực tiếp trên Microsoft Edge',
    '; hoặc Chrome đã bật Chrome Enterprise Core (CBCM).',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallForcelist]',
    `"901"="${extensionId};${updatesXmlUrl}"`,
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallSources]',
    `"901"="${BASE_URL}/*"`,
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist]',
    `"901"="${extensionId};${updatesXmlUrl}"`,
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge\\ExtensionInstallSources]',
    `"901"="${BASE_URL}/*"`,
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(DIST, 'install-policy.reg'), installReg, 'utf8');

  const uninstallReg = [
    'Windows Registry Editor Version 5.00',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallForcelist]',
    '"901"=-',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallSources]',
    '"901"=-',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge\\ExtensionInstallForcelist]',
    '"901"=-',
    '',
    '[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Microsoft\\Edge\\ExtensionInstallSources]',
    '"901"=-',
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(DIST, 'uninstall-policy.reg'), uninstallReg, 'utf8');

  // 4. 1-click Windows updater for unpacked Chrome installations
  const updateBat = [
    '@echo off',
    'chcp 65001 >nul',
    'echo ======================================================',
    'echo  MISA VNPay Auto - Cap nhat ban moi nhat tu GitHub Pages',
    'echo ======================================================',
    'set "TARGET_DIR=%~dp0"',
    'if exist "%TARGET_DIR%.git" (',
    '  echo Dang cap nhat qua git pull...',
    '  git -C "%TARGET_DIR%" pull --ff-only',
    '  if %errorlevel% equ 0 goto DONE',
    ')',
    'echo Dang tai ban moi nhat tu GitHub Pages...',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $zip = Join-Path $env:TEMP 'misa-vnpay-auto.zip'; Invoke-WebRequest -UseBasicParsing -Uri '${zipUrl}' -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $env:TARGET_DIR -Force; Remove-Item $zip -Force"`,
    'if %errorlevel% neq 0 (',
    '  echo [LOI] Khong tai duoc ban cap nhat. Kiem tra ket noi mang!',
    '  pause',
    '  exit /b 1',
    ')',
    ':DONE',
    'echo.',
    'echo [OK] Da cap nhat xong! Hay vao chrome://extensions/ bam nut Reload va F5 lai MISA.',
    'pause',
    ''
  ].join('\r\n');
  fs.writeFileSync(path.join(DIST, 'update-local.bat'), updateBat, 'utf8');

  // 5. GitHub Pages Landing / Download Portal (index.html)
  const indexHtml = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>MISA VNPay Auto v${version} — Cập nhật Online</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f1f5f9;color:#0f172a;margin:0;padding:24px}
    .card{max-width:740px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:24px 28px;box-shadow:0 12px 32px rgba(15,23,42,.08)}
    h1{margin:0 0 6px;color:#0f766e;font-size:24px}
    .meta{color:#475569;font-size:13.5px;margin-bottom:18px}
    .badge{display:inline-block;background:#0d9488;color:#fff;padding:2px 9px;border-radius:999px;font-weight:700;font-size:13px;vertical-align:middle}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:18px 0}
    a.btn{display:block;text-align:center;text-decoration:none;padding:11px 14px;border-radius:9px;font-weight:700;font-size:14px}
    .btn-main{background:#0d9488;color:#fff}
    .btn-blue{background:#1d4ed8;color:#fff}
    .btn-sec{background:#f1f5f9;color:#1e293b;border:1px solid #cbd5e1}
    code{background:#f1f5f9;padding:2px 6px;border-radius:5px;font-size:12.5px}
    .box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-top:16px;font-size:13.5px;line-height:1.55}
    h2{margin:0 0 8px;font-size:15.5px;color:#0f172a}
    ol{margin:6px 0 0;padding-left:20px}
  </style>
</head>
<body>
  <div class="card">
    <h1>⚡ MISA VNPay Auto <span class="badge">v${version}</span></h1>
    <div class="meta">
      Extension ID: <code>${extensionId}</code><br/>
      Cập nhật lúc: <code>${releasedAt}</code>
    </div>

    <div class="grid">
      <a class="btn btn-main" href="./misa-vnpay-auto.zip" download>⬇ Tải bản ZIP (v${version})</a>
      <a class="btn btn-blue" href="./misa-vnpay-auto.crx" download>📦 Tải gói CRX3 (v${version})</a>
      <a class="btn btn-sec" href="./update-local.bat" download>🔄 Tải update-local.bat</a>
      <a class="btn btn-sec" href="./install-policy.reg" download>🛡 Tải install-policy.reg</a>
    </div>

    <div class="box">
      <h2>Cách 1 — Cập nhật nhanh cho máy cài Load Unpacked (Chrome cá nhân)</h2>
      <ol>
        <li>Đặt file <code>update-local.bat</code> vào thư mục tiện ích và bấm đúp mỗi khi Extension báo có bản mới (hoặc tải file <strong>ZIP</strong> về giải nén đè).</li>
        <li>Mở <code>chrome://extensions/</code> → bấm <strong>↻ Reload</strong> → bấm <strong>F5</strong> trên MISA.</li>
      </ol>
    </div>

    <div class="box">
      <h2>Cách 2 — Tự động cập nhật ngầm 100% (Chrome Enterprise / Domain / Edge)</h2>
      <ol>
        <li>Chạy file <code>install-policy.reg</code> với quyền Administrator (hoặc cấu hình Policy <code>ExtensionInstallForcelist</code>).</li>
        <li>Trình duyệt sẽ tự động tải &amp; cập nhật từ <code><a href="./updates.xml">updates.xml</a></code> mỗi khi có bản mới.</li>
        <li>Muốn gỡ chính sách tự cài: chạy <a href="./uninstall-policy.reg" download>uninstall-policy.reg</a>.</li>
      </ol>
    </div>

    <div class="box">
      <h2>Endpoint máy chủ cập nhật</h2>
      <div>Update XML: <a href="./updates.xml"><code>${updatesXmlUrl}</code></a></div>
      <div>Version JSON: <a href="./version.json"><code>${BASE_URL}/version.json</code></a></div>
    </div>
  </div>
</body>
</html>
`;
  fs.writeFileSync(path.join(DIST, 'index.html'), indexHtml, 'utf8');

  console.log(`Built MISA VNPay Auto v${version}`);
  console.log(`  Extension ID : ${extensionId}`);
  console.log(`  ZIP size     : ${zipBuffer.length} bytes`);
  console.log(`  CRX3 size    : ${crxBuffer.length} bytes`);
  console.log(`  Update URL   : ${updatesXmlUrl}`);
}

main();

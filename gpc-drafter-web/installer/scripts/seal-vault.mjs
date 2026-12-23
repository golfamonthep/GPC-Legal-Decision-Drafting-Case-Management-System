import crypto from "crypto";
import fs from "fs";
import path from "path";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ITERATIONS = 100_000;
const SEAT_ID_RE = /^GPC-(?:0[1-9]|10|[A-Z0-9]{2,12})$/;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[k] = next;
        i += 1;
      } else {
        out[k] = "1";
      }
    }
  }
  return out;
}

function randomChunk(len) {
  let s = "";
  for (let i = 0; i < len; i += 1) {
    s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return s;
}

function generateKeys(count) {
  const now = new Date().toISOString();
  const keys = [];
  for (let i = 1; i <= count; i += 1) {
    const keyId = `GPC-${String(i).padStart(2, "0")}`;
    keys.push({
      keyId,
      accessKey: `${keyId}-${randomChunk(4)}-${randomChunk(4)}`,
      label: `นิติกรลำดับที่ ${i}`,
      createdAt: now,
    });
  }
  return keys;
}

function deriveSeatSyncToken(masterSyncToken, keyId) {
  const sig = crypto
    .createHmac("sha256", masterSyncToken.trim())
    .update(`gpc-seat:${keyId.toUpperCase()}`, "utf8")
    .digest("base64url");
  return `v2.${keyId.toUpperCase()}.${sig}`;
}

function sealVault(records, masterSyncToken, portalUrl) {
  const entries = records.map((rec) => {
    const keyId = String(rec.keyId || "").trim().toUpperCase();
    const normKey = String(rec.accessKey || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!SEAT_ID_RE.test(keyId)) throw new Error(`Invalid keyId: ${keyId}`);
    if (!/^[A-Z0-9-]{8,64}$/.test(normKey)) throw new Error(`Invalid accessKey for ${keyId}`);

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(16);
    const dk = crypto.pbkdf2Sync(Buffer.from(normKey, "utf8"), salt, ITERATIONS, 64, "sha256");
    const encKey = dk.subarray(0, 32);
    const macKey = dk.subarray(32, 64);

    const payloadJson = JSON.stringify({
      keyId,
      syncToken: deriveSeatSyncToken(masterSyncToken, keyId),
      portalUrl,
    });
    const cipher = crypto.createCipheriv("aes-256-cbc", encKey, iv);
    const ctBuf = Buffer.concat([cipher.update(payloadJson, "utf8"), cipher.final()]);

    const saltHex = salt.toString("hex");
    const ivHex = iv.toString("hex");
    const ctHex = ctBuf.toString("hex");
    const macHex = crypto
      .createHmac("sha256", macKey)
      .update(`v1|${keyId}|${saltHex}|${ivHex}|${ctHex}`, "utf8")
      .digest("hex");

    return {
      keyId,
      salt: saltHex,
      iv: ivHex,
      ciphertext: ctHex,
      mac: macHex,
    };
  });

  return {
    version: 1,
    kdf: "pbkdf2-sha256",
    iterations: ITERATIONS,
    generatedAt: new Date().toISOString(),
    portalUrl,
    entries,
  };
}

function formatThaiHandout(records, appVersion, portalUrl) {
  const rows = records
    .map(
      (r, idx) =>
        `| ${idx + 1} | \`${r.keyId}\` | \`${r.accessKey}\` | ________________________ | ____/____/______ |`,
    )
    .join("\n");

  return `# เอกสารลับเฉพาะผู้ดูแลระบบ: ตารางรหัส Access Key ประจำตัวนิติกร (10 สิทธิ์)

> **คำเตือนความปลอดภัย**: เอกสารนี้มีรหัสสิทธิ์เฉพาะบุคคลสำหรับติดตั้งโปรแกรม \`GPC-Drafter-Setup-v${appVersion}.exe\` ห้ามเผยแพร่สาธารณะหรืออัปโหลดขึ้น GitHub

- **รุ่นโปรแกรม**: \`v${appVersion}\`
- **เว็บปลายทางซิงค์**: ${portalUrl}
- **หลักการทำงาน**: นิติกรกรอกรหัส Access Key **เพียงครั้งเดียวตอนติดตั้งครั้งแรกบนเครื่อง** (ทำงานออฟไลน์ได้ 100% ไม่ต้องต่อเน็ตตอนติดตั้ง และไม่ต้อง Login ซ้ำทุกวัน) เมื่ออัปเดตเวอร์ชันใหม่ทับเครื่องเดิม ระบบจำสิทธิ์เดิมให้อัตโนมัติ

## ตารางแจกจ่ายรหัสสิทธิ์ (1 คนต่อ 1 รหัส)

| ลำดับ | รหัสสิทธิ์ (Seat ID) | Access Key สำหรับกรอกตอนติดตั้ง | ชื่อ–ตำแหน่งนิติกรผู้รับสิทธิ์ | วันที่มอบ |
| :---: | :---: | :---: | :--- | :---: |
${rows}

## วิธีระงับสิทธิ์รายบุคคล (กรณีนิติกรย้ายงาน หรือเครื่องสูญหาย)

1. ตรวจสอบ **รหัสสิทธิ์ (Seat ID)** ของบุคคลนั้นจากตารางด้านบน (เช่น \`GPC-03\`)
2. เข้าหน้าตั้งค่าโปรเจกต์ **Vercel (\`gpc-drafter-web\`) → Settings → Environment Variables**
3. เพิ่มหรือแก้ไขตัวแปรชื่อ \`REVOKED_ACCESS_KEYS\` โดยใส่รหัสสิทธิ์ที่ต้องการระงับ (หากมีหลายรหัสคั่นด้วยจุลภาค เช่น \`GPC-03,GPC-07\`) แล้วกด **Redeploy**
4. เครื่องที่ใช้รหัสดังกล่าวจะไม่สามารถส่งข้อมูลขึ้นเว็บ \`${portalUrl}\` ได้ทันที (ระบบตอบกลับ \`403 ACCESS_KEY_REVOKED\`) และไม่สามารถปลอมแปลงเป็นรหัสของนิติกรท่านอื่นได้
`;
}

const args = parseArgs(process.argv.slice(2));
const keysPath = args["keys-file"];
const vaultOut = args["vault-out"];
const handoutOut = args["handout-out"] || "";
const portalUrl = args["portal-url"] || "https://gpc-drafter-web.vercel.app";
const appVersion = args["app-version"] || "1.9.0";
const count = Number(args["count"] || 10);
const regenerate = args["regenerate"] === "1";
const masterSyncToken = (process.env.PORTAL_SYNC_TOKEN || "").trim();

if (!keysPath || !vaultOut) {
  console.error("Usage: node seal-vault.mjs --keys-file <path> --vault-out <path> [--handout-out <path>]");
  process.exit(1);
}
if (!masterSyncToken) {
  console.error("PORTAL_SYNC_TOKEN environment variable is required");
  process.exit(1);
}

let records;
if (!regenerate && fs.existsSync(keysPath)) {
  const existing = JSON.parse(fs.readFileSync(keysPath, "utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(existing.keys) || existing.keys.length === 0) {
    throw new Error(`Invalid private keys file format at ${keysPath}`);
  }
  records = existing.keys;
} else {
  records = generateKeys(count);
  fs.mkdirSync(path.dirname(keysPath), { recursive: true });
  fs.writeFileSync(
    keysPath,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), keys: records }, null, 2),
    "utf8",
  );
}

const vault = sealVault(records, masterSyncToken, portalUrl);
fs.mkdirSync(path.dirname(vaultOut), { recursive: true });
fs.writeFileSync(vaultOut, JSON.stringify(vault, null, 2), "utf8");

if (handoutOut) {
  fs.mkdirSync(path.dirname(handoutOut), { recursive: true });
  fs.writeFileSync(handoutOut, formatThaiHandout(records, appVersion, portalUrl), "utf8");
}

console.log(`VAULT_SEALED entries=${vault.entries.length} kdf=${vault.kdf} iterations=${vault.iterations}`);

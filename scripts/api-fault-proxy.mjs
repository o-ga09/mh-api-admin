// 管理 API の応答を意図的に壊して、画面のエラー表示（401 / 403 / 422 / 5xx / 接続失敗 / 想定外の応答 / 遅延）を確認するための検証用プロキシ。
// 使い方: UPSTREAM=http://127.0.0.1:3100 node scripts/api-fault-proxy.mjs（待ち受け: 127.0.0.1:3200）
//   Next.js 側は ADMIN_API_BASE_URL=http://127.0.0.1:3200 にする。応答は FAULT_FILE（既定 /tmp/admin-api-fault）の内容で切り替わる:
//   ok（そのまま中継）/ 401 / 403 / 422 / 500 / 502html（統一エラー形式でない失敗）/ badjson（スキーマに合わない 200）/ down（接続を切る）/ slow（4 秒遅らせる）
//   例: echo 401 > /tmp/admin-api-fault
import fs from "node:fs";
import http from "node:http";

const UPSTREAM = process.env.UPSTREAM ?? "http://127.0.0.1:3100";
const FAULT_FILE = process.env.FAULT_FILE ?? "/tmp/admin-api-fault";
const mode = () => {
  try {
    return fs.readFileSync(FAULT_FILE, "utf8").trim() || "ok";
  } catch {
    return "ok";
  }
};
const error = (res, status, code, message, fields) => {
  res.writeHead(status, { "Content-Type": "application/json", "X-Request-Id": "fault-proxy" });
  res.end(JSON.stringify({ error: { code, message, ...(fields ? { fields } : {}) } }));
};

http
  .createServer(async (req, res) => {
    const m = mode();
    if (m === "401") return error(res, 401, "unauthorized", "invalid signature");
    if (m === "403") return error(res, 403, "forbidden", "forbidden");
    if (m === "422") return error(res, 422, "validation_failed", "入力に誤りがあります", [{ field: "name", message: "必須です" }]);
    if (m === "500") return error(res, 500, "internal", "internal error");
    if (m === "502html") {
      res.writeHead(502, { "Content-Type": "text/html" });
      return res.end("<html>Bad Gateway</html>");
    }
    if (m === "badjson") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ items: [{ id: "x" }], total: 1, page: 1, pageSize: 20 }));
    }
    if (m === "down") return req.destroy();
    if (m === "slow") await new Promise((r) => setTimeout(r, 4000));
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length"].includes(k)));
    const up = await fetch(UPSTREAM + req.url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const out = Object.fromEntries(up.headers);
    delete out["content-encoding"]; // fetch が展開済み
    delete out["content-length"];
    res.writeHead(up.status, out);
    res.end(Buffer.from(await up.arrayBuffer()));
  })
  .listen(3200, "127.0.0.1", () => console.log(`fault proxy: 127.0.0.1:3200 -> ${UPSTREAM} (mode file: ${FAULT_FILE})`));

/** ファイル本体はブラウザから R2 の署名付き URL へ直接 PUT する（サーバーが発行した URL とヘッダーをそのまま使う）。失敗なら画面向けの理由、成功なら null */
export async function putToR2(file: File, url: string, headers: Record<string, string>): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "PUT", headers, body: file });
    return res.ok ? null : `R2 が ${res.status} を返しました`;
  } catch {
    return "R2 に接続できませんでした（ネットワーク、または R2 の CORS 設定を確認してください）";
  }
}

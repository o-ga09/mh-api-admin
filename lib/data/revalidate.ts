import { revalidatePath } from "next/cache";

// 書き込み後に、その結果を表示している画面のキャッシュを破棄する（Server Action の中で呼ぶ）。
// 一覧・詳細・件数・ダッシュボード・監査ログが対象。承認待ちの件数はサイドメニュー（レイアウト）にも出るので、ステージングの更新はレイアウトごと破棄する。

export function revalidateData() {
  revalidatePath("/data");
  revalidatePath("/data/[table]", "page");
  revalidatePath("/data/[table]/[id]", "page");
  revalidatePath("/audit");
  revalidatePath("/");
}

export function revalidateStaging() {
  revalidateData(); // 承認は本番テーブルを書き換える
  revalidatePath("/", "layout");
}

"use client";

import { FileImage, FileSpreadsheet, FileVideo, Upload, X } from "lucide-react";
import { useId, useState, type DragEvent, type ReactNode } from "react";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { IconContainer } from "./IconContainer";
import styles from "./FileDropzone.module.css";

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export interface DropzoneKind {
  /** ファイル種別の表示名（バッジ） */
  label: string;
  icon: ReactNode;
}

/** 受け付けるファイルの種類。既定は画像・動画 */
export interface DropzoneKinds {
  accept: string;
  /** 選んだ・ドロップしたファイルのうち、受け付けるもの */
  filter: (f: File) => boolean;
  describe: (f: File) => DropzoneKind;
  title: string;
  hint: string;
}

export const MEDIA_KINDS: DropzoneKinds = {
  accept: "image/*,video/*",
  filter: (f) => f.type.startsWith("image/") || f.type.startsWith("video/"),
  describe: (f) => (f.type.startsWith("video/") ? { label: "動画", icon: <FileVideo size={18} aria-hidden="true" /> } : { label: "画像", icon: <FileImage size={18} aria-hidden="true" /> }),
  title: "画像・動画をここにドロップ、またはクリックして選択",
  hint: "動画はフレームを切り出さず、そのまま抽出に渡します。元ファイルは R2 の非公開領域に保存されます。",
};

export const CSV_KINDS: DropzoneKinds = {
  accept: ".csv,text/csv",
  filter: (f) => f.type === "text/csv" || f.name.toLowerCase().endsWith(".csv"),
  describe: () => ({ label: "CSV", icon: <FileSpreadsheet size={18} aria-hidden="true" /> }),
  title: "CSV をここにドロップ、またはクリックして選択",
  hint: "UTF-8。1 行目は項目名（API 名）のヘッダ、空のセルは値なし。1 回で 5,000 行・1 MiB まで。",
};

interface Props {
  onChange?: (files: File[]) => void;
  /** 受け付けるファイルの種類（既定は画像・動画） */
  kinds?: DropzoneKinds;
  /** 複数選べるか（既定は複数）。false なら、選び直すと置き換える */
  multiple?: boolean;
  /** 入力欄のアクセシブルな名前 */
  inputLabel?: string;
}

/** ファイルのドロップ領域。選択したファイルを一覧にするだけ（アップロードや読み込みは呼び出し側） */
export function FileDropzone({ onChange, kinds = MEDIA_KINDS, multiple = true, inputLabel }: Props) {
  const id = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);

  function update(next: File[]) {
    setFiles(next);
    onChange?.(next);
  }
  function add(list: FileList | null) {
    if (!list) return;
    const accepted = Array.from(list).filter(kinds.filter);
    if (accepted.length === 0) return;
    update(multiple ? [...files, ...accepted] : accepted.slice(0, 1));
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  }

  return (
    <div>
      <label htmlFor={id} className={styles.zone} data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
        <IconContainer fill="primary" size="lg" ring>
          <Upload size={26} />
        </IconContainer>
        <span className={styles.title}>{kinds.title}</span>
        <span className={styles.hint}>{kinds.hint}</span>
        <input id={id} className={styles.input} type="file" accept={kinds.accept} multiple={multiple} aria-label={inputLabel} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </label>
      {files.length ? (
        <ul className={styles.files} aria-label="選択したファイル">
          {files.map((f, i) => {
            const kind = kinds.describe(f);
            return (
              <li key={`${f.name}-${i}`} className={styles.file}>
                {kind.icon}
                <span className={styles.name}>{f.name}</span>
                <Badge tone="neutral">{kind.label}</Badge>
                <span className={styles.size}>{formatSize(f.size)}</span>
                <Button variant="ghost" size="sm" iconOnly aria-label={`${f.name} を外す`} onClick={() => update(files.filter((_, j) => j !== i))}>
                  <X size={16} />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

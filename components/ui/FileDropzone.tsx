"use client";

import { FileImage, FileVideo, Upload, X } from "lucide-react";
import { useId, useState, type DragEvent } from "react";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { IconContainer } from "./IconContainer";
import styles from "./FileDropzone.module.css";

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** 画像・動画のドロップ領域。選択したファイルを一覧にするだけ（アップロードはしない） */
export function FileDropzone({ onChange }: { onChange?: (files: File[]) => void }) {
  const id = useId();
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);

  function update(next: File[]) {
    setFiles(next);
    onChange?.(next);
  }
  function add(list: FileList | null) {
    if (!list) return;
    const accepted = Array.from(list).filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
    update([...files, ...accepted]);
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
        <span className={styles.title}>画像・動画をここにドロップ、またはクリックして選択</span>
        <span className={styles.hint}>動画はフレームを切り出さず、そのまま抽出に渡します。元ファイルは R2 の非公開領域に保存されます。</span>
        <input id={id} className={styles.input} type="file" accept="image/*,video/*" multiple onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </label>
      {files.length ? (
        <ul className={styles.files} aria-label="選択したファイル">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className={styles.file}>
              {f.type.startsWith("video/") ? <FileVideo size={18} aria-hidden="true" /> : <FileImage size={18} aria-hidden="true" />}
              <span className={styles.name}>{f.name}</span>
              <Badge tone="neutral">{f.type.startsWith("video/") ? "動画" : "画像"}</Badge>
              <span className={styles.size}>{formatSize(f.size)}</span>
              <Button variant="ghost" size="sm" iconOnly aria-label={`${f.name} を外す`} onClick={() => update(files.filter((_, j) => j !== i))}>
                <X size={16} />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

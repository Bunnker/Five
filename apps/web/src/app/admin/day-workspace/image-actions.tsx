import { useId, useState, type ReactNode } from "react";

type ImageSource = "candidates" | "library" | "upload" | "regenerate";

/** Controls only disclosure; the date workspace owns all requests and mutations. */
export function DayImageActions({
  children,
  disabled,
  hasPlan,
  onChangeOutfit,
  onPickImage,
  onWithdraw,
}: {
  children?: ReactNode;
  disabled: boolean;
  hasPlan: boolean;
  onChangeOutfit: () => void;
  onPickImage: (source: ImageSource) => void;
  onWithdraw?: () => void;
}) {
  const [expanded, setExpanded] = useState<"images" | "more" | null>(null);
  const id = useId();
  return (
    <div className="day-image-actions">
      <div className="day-image-actions__primary">
        <button
          type="button"
          className="admin-button admin-button--primary"
          disabled={disabled}
          aria-expanded={expanded === "images"}
          aria-controls={`${id}-images`}
          onClick={() => setExpanded(expanded === "images" ? null : "images")}
        >
          更换图片
        </button>
        <button type="button" disabled={disabled} onClick={onChangeOutfit}>
          换搭配
        </button>
        {onWithdraw ? (
          <button
            type="button"
            className="day-image-actions__more"
            disabled={disabled}
            aria-expanded={expanded === "more"}
            aria-controls={`${id}-more`}
            onClick={() => setExpanded(expanded === "more" ? null : "more")}
          >
            更多操作
          </button>
        ) : null}
      </div>
      <div id={`${id}-images`} className="day-image-sources" hidden={expanded !== "images"}>
        {hasPlan ? (
          <>
            <p>此搭配已绑定方案，请在方案中选择匹配图片。</p>
            <button type="button" disabled={disabled} onClick={onChangeOutfit}>
              选择方案配图
            </button>
          </>
        ) : (
          <>
            <p>选一张符合当前穿搭的图片，最后统一保存生效。</p>
            <div className="day-image-sources__options">
              <button type="button" disabled={disabled} onClick={() => onPickImage("candidates")}>
                选择已有候选
              </button>
              <button type="button" disabled={disabled} onClick={() => onPickImage("library")}>
                从图库选择
              </button>
              <button type="button" disabled={disabled} onClick={() => onPickImage("upload")}>
                手动上传
              </button>
              <button type="button" disabled={disabled} onClick={() => onPickImage("regenerate")}>
                重新生成
              </button>
            </div>
          </>
        )}
        {children}
      </div>
      <div id={`${id}-more`} className="day-image-sources" hidden={expanded !== "more"}>
        <p>发现问题时可下线图片，日期和文字仍保留。</p>
        <button
          type="button"
          className="day-image-actions__danger"
          disabled={disabled}
          onClick={onWithdraw}
        >
          单图下线
        </button>
      </div>
    </div>
  );
}

export function DayImagePreview({ src, alt, title }: { src: string; alt: string; title: string }) {
  return (
    <a
      className="day-image-preview"
      href={src}
      target="_blank"
      rel="noreferrer"
      aria-label={`查看${title}原图（新窗口）`}
    >
      <img src={src} alt={alt} />
      <span>查看原图 ↗</span>
    </a>
  );
}

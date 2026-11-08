import type { components } from "@five/api-contract";
import { reviewedColorPalette } from "../../../lib/color-palette";
import type { CatalogueFilters, LibraryTab } from "./use-library-catalogue";

const dayLabels: Record<components["schemas"]["ElementCode"], string> = {
  wood: "木日",
  fire: "火日",
  earth: "土日",
  metal: "金日",
  water: "水日",
};
const slotLabels: Record<components["schemas"]["DailyImageSlot"], string> = {
  required_primary: "主图",
  required_alternative: "备选图",
  optional: "可选图",
};
const days = Object.entries(dayLabels);
const slots = Object.entries(slotLabels);

export function LibraryFilters({
  tab,
  value,
  onChange,
  onRefresh,
  loading,
}: {
  tab: LibraryTab;
  value: CatalogueFilters;
  onChange: (next: CatalogueFilters) => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  return (
    <>
      <div className="outfit-toolbar">
        {tab === "images" ? (
          <>
            <label>
              适用日五行
              <select
                value={value.dayElement ?? ""}
                onChange={(event) => {
                  const dayElement = Object.keys(dayLabels).find(
                    (key): key is components["schemas"]["ElementCode"] =>
                      key === event.target.value,
                  );
                  onChange({ ...value, dayElement });
                }}
              >
                <option value="">全部日五行</option>
                {days.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              图片用途
              <select
                value={value.imageSlot ?? ""}
                onChange={(event) => {
                  const imageSlot = Object.keys(slotLabels).find(
                    (key): key is components["schemas"]["DailyImageSlot"] =>
                      key === event.target.value,
                  );
                  onChange({ ...value, imageSlot });
                }}
              >
                <option value="">全部用途（含细节图）</option>
                {slots.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        <label>
          月份
          <select
            value={value.month ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                month: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          >
            <option value="">全部月份</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
              <option key={month} value={month}>
                {month}月
              </option>
            ))}
          </select>
        </label>
        <label>
          场景
          <select
            value={value.scenario ?? ""}
            onChange={(event) => onChange({ ...value, scenario: event.target.value || undefined })}
          >
            <option value="">全部场景</option>
            <option value="daily">日常</option>
            <option value="commute">通勤</option>
          </select>
        </label>
        {tab === "images" ? (
          <>
            <label>
              颜色
              <select
                value={value.colorCode ?? ""}
                onChange={(event) =>
                  onChange({ ...value, colorCode: event.target.value || undefined })
                }
              >
                <option value="">全部颜色</option>
                {Object.entries(reviewedColorPalette).map(([code, color]) => (
                  <option key={code} value={code}>
                    {color.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              状态
              <select
                value={value.eligible === undefined ? "" : String(value.eligible)}
                onChange={(event) =>
                  onChange({
                    ...value,
                    eligible: event.target.value === "" ? undefined : event.target.value === "true",
                  })
                }
              >
                <option value="">全部图片</option>
                <option value="true">可复用</option>
                <option value="false">待整理或已暂停</option>
              </select>
            </label>
          </>
        ) : null}
        <button
          type="button"
          className="admin-button admin-button--quiet"
          onClick={onRefresh}
          disabled={loading}
        >
          刷新
        </button>
      </div>
      {tab === "images" && (value.dayElement || value.imageSlot) ? (
        <p className="outfit-muted">
          {value.imageSlot
            ? "已按封面用途核对全身构图与主辅配色。"
            : "按当日大吉、次吉、平色查找，包含细节图；选择用途可进一步筛选封面。"}
          图片检查状态单独展示，选入日期时还会核对具体搭配和使用记录。
        </p>
      ) : null}
    </>
  );
}

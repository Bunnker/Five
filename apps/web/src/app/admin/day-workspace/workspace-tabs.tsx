"use client";

const tabs = [
  { id: "outfits", label: "穿搭配图" },
  { id: "basis", label: "配色依据" },
  { id: "copy", label: "文案编辑" },
  { id: "history", label: "版本记录" },
] as const;

export type WorkspaceTab = (typeof tabs)[number]["id"];

export function WorkspaceTabs({
  active,
  disabled,
  onChange,
}: {
  active: WorkspaceTab;
  disabled: boolean;
  onChange: (tab: WorkspaceTab) => void;
}) {
  return (
    <div className="day-workspace-tabs" role="tablist" aria-label="日期工作台">
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          id={`day-tab-${tab.id}`}
          role="tab"
          type="button"
          disabled={disabled}
          aria-selected={active === tab.id}
          aria-controls={`day-panel-${tab.id}`}
          tabIndex={active === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => {
            const next =
              event.key === "ArrowRight"
                ? (index + 1) % tabs.length
                : event.key === "ArrowLeft"
                  ? (index + tabs.length - 1) % tabs.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : null;
            if (next === null) return;
            event.preventDefault();
            const target = tabs[next]!;
            onChange(target.id);
            document.getElementById(`day-tab-${target.id}`)?.focus();
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

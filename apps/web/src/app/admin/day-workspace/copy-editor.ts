import type { CompleteTodayPageData } from "../../../lib/today";
import type { DailyImageSlot, DayCorrectionCommand, DayCorrectionWorkingCopy } from "../admin-api";

type TierExplanationCommand = Extract<DayCorrectionCommand, { kind: "set_tier_explanation" }>;
type EditableTierCode = TierExplanationCommand["tierCode"];

export type SelectionDescriptor =
  | { kind: "balance" }
  | { kind: "basis" }
  | { kind: "calendar" }
  | { field: "disclaimer" | "title"; formulaId: string; kind: "formula" }
  | { imageSlot: DailyImageSlot; kind: "image" }
  | { kind: "share" }
  | { kind: "tier_algorithm"; tierCode: EditableTierCode }
  | { kind: "tier_explanation"; tierCode: EditableTierCode }
  | { kind: "unknown" };

export function selectionDescriptor(selectionKey: string): SelectionDescriptor {
  if (selectionKey === "calendar.summary") return { kind: "calendar" };
  if (selectionKey === "balanceSuggestion.description") return { kind: "balance" };
  if (selectionKey === "basis.disclaimer") return { kind: "basis" };
  if (selectionKey === "share.copy") return { kind: "share" };

  const tierMatch = /^tier\.(da_ji|ci_ji|ping|jiao_cha|bu_li)\.(algorithm|explanation)$/u.exec(
    selectionKey,
  );
  if (tierMatch?.[1] !== undefined) {
    const tierCode = tierMatch[1] as EditableTierCode;
    return tierMatch[2] === "algorithm"
      ? { kind: "tier_algorithm", tierCode }
      : { kind: "tier_explanation", tierCode };
  }

  const formulaMatch = /^formula\.(.+)\.(title|disclaimer)$/u.exec(selectionKey);
  if (
    formulaMatch?.[1] !== undefined &&
    (formulaMatch[2] === "title" || formulaMatch[2] === "disclaimer")
  ) {
    return { field: formulaMatch[2], formulaId: formulaMatch[1], kind: "formula" };
  }

  const imageMatch = /^image\.(required_primary|required_alternative|optional)$/u.exec(
    selectionKey,
  );
  if (imageMatch?.[1] !== undefined) {
    return { imageSlot: imageMatch[1] as DailyImageSlot, kind: "image" };
  }
  return { kind: "unknown" };
}

export type QuickEditOption = {
  group: "image" | "outfit" | "support" | "tier";
  label: string;
  selectionKey: string;
};

const tierQuickEditLabels: Record<EditableTierCode, string> = {
  bu_li: "不利颜色说明",
  ci_ji: "次吉颜色说明",
  da_ji: "大吉颜色说明",
  jiao_cha: "较差颜色说明",
  ping: "平档颜色说明",
};

export function quickEditOption(
  selectionKey: string,
  today: CompleteTodayPageData | null,
  workingCopy: DayCorrectionWorkingCopy | null = null,
): QuickEditOption | null {
  const selection = selectionDescriptor(selectionKey);
  if (selection.kind === "tier_explanation") {
    return {
      group: "tier",
      label: tierQuickEditLabels[selection.tierCode],
      selectionKey,
    };
  }
  if (selection.kind === "formula") {
    const formula = today?.outfitPreviewSection.cards.find(
      (candidate) => candidate.formulaId === selection.formulaId,
    );
    const title =
      workingCopy?.modules.copy_and_formula?.outfitFormulas.find(
        (candidate) => candidate.formulaId === selection.formulaId,
      )?.title ??
      formula?.title ??
      "穿搭方案";
    return {
      group: "outfit",
      label: selection.field === "title" ? `“${title}”标题` : `“${title}”穿搭说明`,
      selectionKey,
    };
  }
  if (selection.kind === "balance") {
    return { group: "support", label: "配饰补充建议", selectionKey };
  }
  if (selection.kind === "basis") {
    return { group: "support", label: "页面底部参考说明", selectionKey };
  }
  if (selection.kind === "share") {
    return { group: "support", label: "分享文案", selectionKey };
  }
  if (selection.kind === "image") {
    const imageLabels: Record<DailyImageSlot, string> = {
      optional: "可选模特图",
      required_alternative: "备选模特图",
      required_primary: "主模特图",
    };
    return { group: "image", label: imageLabels[selection.imageSlot], selectionKey };
  }
  return null;
}

export function selectedCopy(
  today: CompleteTodayPageData | null,
  selection: SelectionDescriptor | null,
): string {
  if (today === null || selection === null) return "";
  if (selection.kind === "tier_explanation") {
    const tierCode = selection.tierCode;
    const positive = [today.daJiCard, today.ciJiCard, today.pingCard].find(
      (card) => card.tierCode === tierCode,
    );
    return (
      positive?.explanation ??
      today.attentionSection.groups.find((group) => group.tierCode === tierCode)?.explanation ??
      ""
    );
  }
  if (selection.kind === "formula") {
    const card = today.outfitPreviewSection.cards.find(
      (candidate) => candidate.formulaId === selection.formulaId,
    );
    return selection.field === "title" ? (card?.title ?? "") : (card?.description ?? "");
  }
  if (selection.kind === "balance") {
    return today.attentionSection.balanceSuggestion.description;
  }
  if (selection.kind === "basis") return today.basis.disclaimer;
  if (selection.kind === "share") return today.share.copyText;
  return "";
}

export function commandForSelection(
  selection: SelectionDescriptor,
  value: string,
): DayCorrectionCommand | null {
  if (selection.kind === "tier_explanation") {
    return {
      explanation: value,
      kind: "set_tier_explanation",
      tierCode: selection.tierCode,
    };
  }
  if (selection.kind === "formula") {
    return selection.field === "title"
      ? { formulaId: selection.formulaId, kind: "set_outfit_formula_title", title: value }
      : {
          disclaimer: value,
          formulaId: selection.formulaId,
          kind: "set_outfit_formula_disclaimer",
        };
  }
  if (selection.kind === "balance") {
    return { description: value, kind: "set_balance_suggestion_description" };
  }
  if (selection.kind === "basis") {
    return { disclaimer: value, kind: "set_basis_disclaimer" };
  }
  if (selection.kind === "share") return { copyText: value, kind: "set_share_copy" };
  return null;
}

export function updatePreviewCopy(
  today: CompleteTodayPageData,
  selection: SelectionDescriptor,
  value: string,
): CompleteTodayPageData {
  if (selection.kind === "tier_explanation") {
    const tierCode = selection.tierCode;
    if (today.daJiCard.tierCode === tierCode) {
      return { ...today, daJiCard: { ...today.daJiCard, explanation: value } };
    }
    if (today.ciJiCard.tierCode === tierCode) {
      return { ...today, ciJiCard: { ...today.ciJiCard, explanation: value } };
    }
    if (today.pingCard.tierCode === tierCode) {
      return { ...today, pingCard: { ...today.pingCard, explanation: value } };
    }
    return {
      ...today,
      attentionSection: {
        ...today.attentionSection,
        groups: today.attentionSection.groups.map((group) =>
          group.tierCode === tierCode ? { ...group, explanation: value } : group,
        ) as CompleteTodayPageData["attentionSection"]["groups"],
      },
    };
  }
  if (selection.kind === "formula") {
    return {
      ...today,
      outfitPreviewSection: {
        ...today.outfitPreviewSection,
        cards: today.outfitPreviewSection.cards.map((card) =>
          card.formulaId !== selection.formulaId
            ? card
            : selection.field === "title"
              ? { ...card, title: value }
              : { ...card, description: value },
        ) as CompleteTodayPageData["outfitPreviewSection"]["cards"],
      },
    };
  }
  if (selection.kind === "balance") {
    return {
      ...today,
      attentionSection: {
        ...today.attentionSection,
        balanceSuggestion: {
          ...today.attentionSection.balanceSuggestion,
          description: value,
        } as CompleteTodayPageData["attentionSection"]["balanceSuggestion"],
      },
    };
  }
  if (selection.kind === "basis") {
    return { ...today, basis: { ...today.basis, disclaimer: value } };
  }
  return selection.kind === "share"
    ? { ...today, share: { ...today.share, copyText: value } }
    : today;
}

export type CopyEditorState = {
  editValues: Record<string, string>;
  savedEditValues: Record<string, string>;
  today: CompleteTodayPageData | null;
};

export function workingCopyValue(
  workingCopy: DayCorrectionWorkingCopy,
  selection: SelectionDescriptor,
): string | null {
  if (selection.kind === "tier_explanation") {
    return (
      workingCopy.modules.calendar_algorithm?.tiers.find(
        (tier) => tier.tierCode === selection.tierCode,
      )?.explanation ?? null
    );
  }
  const copy = workingCopy.modules.copy_and_formula;
  if (copy === null) return null;
  if (selection.kind === "formula") {
    const formula = copy.outfitFormulas.find(
      (candidate) => candidate.formulaId === selection.formulaId,
    );
    if (formula === undefined) return null;
    return selection.field === "title" ? formula.title : formula.disclaimer;
  }
  if (selection.kind === "balance") return copy.balanceSuggestion.description;
  if (selection.kind === "basis") return copy.basis.disclaimer;
  if (selection.kind === "share") return copy.share.copyText;
  return null;
}

export function workingCopyEditKeys(
  base: readonly string[],
  copy: DayCorrectionWorkingCopy | null,
): string[] {
  if (copy === null) return [...base];
  const calendar = copy.modules.calendar_algorithm;
  const content = copy.modules.copy_and_formula;
  const declaredText = base.filter((key) => {
    const option = quickEditOption(key, null);
    return option !== null && option.group !== "image" && !key.startsWith("formula.");
  });
  const moduleText = [
    ...(calendar?.tiers.map((tier) => `tier.${tier.tierCode}.explanation`) ?? []),
    ...(content ? ["balanceSuggestion.description", "basis.disclaimer", "share.copy"] : []),
  ];
  const textKeys = declaredText.length > 0 ? declaredText : moduleText;
  return [
    ...base.filter((key) => quickEditOption(key, null)?.group === "image"),
    ...textKeys.filter((key) => workingCopyValue(copy, selectionDescriptor(key)) !== null),
    ...(content?.outfitFormulas.flatMap((formula) => [
      `formula.${formula.formulaId}.title`,
      `formula.${formula.formulaId}.disclaimer`,
    ]) ?? []),
  ];
}

// Local preview receives a new projection; saved modules and their revision stay authoritative.
export function previewModulesWithCopy(
  modules: DayCorrectionWorkingCopy["modules"],
  values: Readonly<Record<string, string>>,
): DayCorrectionWorkingCopy["modules"] {
  const calendar = modules.calendar_algorithm;
  const content = modules.copy_and_formula;
  return {
    ...modules,
    calendar_algorithm:
      calendar === null
        ? null
        : {
            ...calendar,
            tiers: calendar.tiers.map((tier) => ({
              ...tier,
              explanation: values[`tier.${tier.tierCode}.explanation`] ?? tier.explanation,
            })),
          },
    copy_and_formula:
      content === null
        ? null
        : {
            ...content,
            outfitFormulas: content.outfitFormulas.map((formula) => ({
              ...formula,
              title: values[`formula.${formula.formulaId}.title`] ?? formula.title,
              disclaimer: values[`formula.${formula.formulaId}.disclaimer`] ?? formula.disclaimer,
            })),
            balanceSuggestion: {
              ...content.balanceSuggestion,
              description:
                values["balanceSuggestion.description"] ?? content.balanceSuggestion.description,
            },
            basis: {
              ...content.basis,
              disclaimer: values["basis.disclaimer"] ?? content.basis.disclaimer,
            },
            share: { ...content.share, copyText: values["share.copy"] ?? content.share.copyText },
          },
  };
}

export function reconcileWorkingCopyCopy(
  state: CopyEditorState,
  baselineToday: CompleteTodayPageData | null,
  editableSelectionKeys: readonly string[],
  workingCopy: DayCorrectionWorkingCopy,
): { changedSelectionKeys: Set<string>; state: CopyEditorState } {
  const editValues = { ...state.editValues };
  const savedEditValues = { ...state.savedEditValues };
  const changedSelectionKeys = new Set<string>();
  let today = state.today;

  for (const selectionKey of editableSelectionKeys) {
    const selection = selectionDescriptor(selectionKey);
    const authoritativeValue = workingCopyValue(workingCopy, selection);
    if (authoritativeValue === null) continue;
    const localValue = editValues[selectionKey] ?? "";
    const localIsDirty = localValue !== (savedEditValues[selectionKey] ?? "");
    savedEditValues[selectionKey] = authoritativeValue;
    if (!localIsDirty) editValues[selectionKey] = authoritativeValue;
    if (today !== null) {
      today = updatePreviewCopy(today, selection, localIsDirty ? localValue : authoritativeValue);
    }
    if (authoritativeValue !== selectedCopy(baselineToday, selection)) {
      changedSelectionKeys.add(selectionKey);
    }
  }

  return {
    changedSelectionKeys,
    state: { editValues, savedEditValues, today },
  };
}

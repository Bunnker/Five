/**
 * Read-only preflight for locally downloaded gallery candidates.
 *
 * This script deliberately has no HTTP, database, browser, or provider client
 * dependency. It only reads local evidence files and PNG bytes, then writes a
 * reviewable ledger under output/research. The ledger is not an upload queue:
 * unresolved rights records, image slots, and server planVersion values stay
 * null and every entry remains readyForExecute=false.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

type JsonRecord = Record<string, unknown>;

const REPOSITORY_ROOT = resolve(dirname(__filename), "../../..");
const RESEARCH_ROOT = join(REPOSITORY_ROOT, "output/research/gender-lifestyle-20261026");
const AUDIT_PATH = join(RESEARCH_ROOT, "image-provenance-c2pa-audit-20261107.json");
const MALE_MANIFEST_PATH = join(
  REPOSITORY_ROOT,
  "output/imagegen/male-plan-image-candidates-20261101/manifest.json",
);
const MALE_PROMPT_PACK_PATH = join(RESEARCH_ROOT, "male-plan-image-prompts-20261101.json");
const V2_PROMPT_PACK_PATH = join(RESEARCH_ROOT, "male-plan-v2-image-prompts-20261107.json");
const MALE_DRAFT_PATH = join(RESEARCH_ROOT, "male-plan-v2-draft-20261107.json");
const FEMALE_DRAFT_PATH = join(RESEARCH_ROOT, "female-plan-v2-draft-20261107.json");
const ACTIVE_STATE_PATH = join(RESEARCH_ROOT, "active-generation-state-current.json");
const RECOVERY_PATH = join(RESEARCH_ROOT, "generation-recovery-long-coat-plan2-20261107.json");
const OUTPUT_JSON_PATH = join(RESEARCH_ROOT, "gallery-import-preflight-ledger-20261107.json");
const OUTPUT_MD_PATH = join(RESEARCH_ROOT, "gallery-import-preflight-ledger-20261107.md");

const readJson = (path: string): JsonRecord => JSON.parse(readFileSync(path, "utf8")) as JsonRecord;
const absolute = (path: string): string =>
  isAbsolute(path) ? path : resolve(REPOSITORY_ROOT, path);
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const stringValue = (value: unknown): string | null => (typeof value === "string" ? value : null);
const recordValue = (value: unknown): JsonRecord =>
  typeof value === "object" && value !== null ? (value as JsonRecord) : {};
const arrayValue = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function pngDimensions(bytes: Buffer): { width: number; height: number } {
  if (
    bytes.length < 24 ||
    bytes.toString("ascii", 1, 4) !== "PNG" ||
    bytes.toString("ascii", 12, 16) !== "IHDR"
  )
    throw new Error("Expected a PNG with an IHDR chunk");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function sourceReference(path: string, planRef: string): string {
  return `${path}#${planRef}`;
}

function check(value: boolean, name: string): { check: string; passed: boolean; message: string } {
  return { check: name, passed: value, message: value ? "verified" : "failed" };
}

export type GalleryImportPreflightLedger = JsonRecord & { entries: JsonRecord[] };

export function buildGalleryImportPreflight(): GalleryImportPreflightLedger {
  const audit = readJson(AUDIT_PATH);
  const manifest = readJson(MALE_MANIFEST_PATH);
  const oldPromptPack = readJson(MALE_PROMPT_PACK_PATH);
  const v2PromptPack = readJson(V2_PROMPT_PACK_PATH);
  const activeState = readJson(ACTIVE_STATE_PATH);
  const maleDraft = readJson(MALE_DRAFT_PATH);
  const femaleDraft = readJson(FEMALE_DRAFT_PATH);
  const recovery = readJson(RECOVERY_PATH);

  const manifestByPlan = new Map(
    arrayValue(manifest.entries).map((value) => {
      const entry = recordValue(value);
      return [stringValue(entry.planRef) ?? "", entry] as const;
    }),
  );
  const oldPromptByPlan = new Map(
    arrayValue(oldPromptPack.entries).map((value) => {
      const entry = recordValue(value);
      return [stringValue(entry.planRef) ?? "", entry] as const;
    }),
  );
  const v2PromptByPlan = new Map(
    arrayValue(v2PromptPack.entries).map((value) => {
      const entry = recordValue(value);
      return [stringValue(entry.planRef) ?? "", entry] as const;
    }),
  );
  const activeTask = recordValue(activeState.currentTask);
  const recoveryByPlan = new Map([[stringValue(recovery.planRef) ?? "", recovery]]);
  const allAuditEntries = arrayValue(audit.entries).map(recordValue);
  // Keep the downloaded candidate visible if the append-only C2PA audit JSON
  // arrives a little later. In that case every C2PA result remains unverified.
  const v2AuditEntries = allAuditEntries.filter((entry) =>
    (stringValue(entry.planRef) ?? "").startsWith("male-v2"),
  );
  const activePlanRef = stringValue(activeTask.planRef);
  const activeSha256 = stringValue(activeTask.imageSha256);
  const handoffPlanRef = "male-v2-20261107|male_v2_long_down_oxford|fire|coffee|purple";
  const handoffSha256 = "d19af8d44294b147c1606267c59081a5f702135a36cf781ee39cf5b8902ae419";
  const handoffPath = absolute(
    "output/imagegen/male-plan-v2-20261107/male-v2_long_down_oxford-fire-coffee-purple-20261107.png",
  );
  const pendingPlanRef = activePlanRef ?? handoffPlanRef;
  const pendingSha256 = activeSha256 ?? handoffSha256;
  if (
    activeSha256 &&
    !v2AuditEntries.some((entry) => stringValue(entry.sha256After) === activeSha256)
  ) {
    const pendingEntry = {
      path: handoffPath,
      sha256After: pendingSha256,
      // Keep the canonical active-state planRef here. The entry is explicitly
      // marked pendingC2paAudit, so the mapper below will not reinterpret it.
      planRef: pendingPlanRef,
      candidateVisualStatus: stringValue(activeTask.visualStatus) ?? "candidate_review_needed",
      sourceConversationUrl: stringValue(activeTask.conversationUrl),
      sourceSha256FromVisualRollup: null,
      sourceSha256MatchesVisualRollup: null,
      generatedAt: null,
      generatedAtMeaning:
        "C2PA audit record not present in local append-only audit at preflight time",
      sourceModel: stringValue(activeTask.sourceModel),
      assetBinding: { matches: false },
      assertionHashChecks: [],
      signature: { claimSignatureCryptographicallyVerified: false, externalTrustVerified: false },
      pendingC2paAudit: true,
    };
    allAuditEntries.push(pendingEntry);
    v2AuditEntries.push(pendingEntry);
  }
  if (v2AuditEntries.length !== 34)
    throw new Error(
      `Expected exactly 34 current male V2 audit entries, got ${v2AuditEntries.length}`,
    );
  const auditEntries = allAuditEntries;

  const entries = auditEntries.map((auditEntry) => {
    const auditPlanRef = stringValue(auditEntry.planRef);
    if (!auditPlanRef) throw new Error("C2PA audit entry has no planRef");
    const localFile = absolute(stringValue(auditEntry.path) ?? "");
    const bytes = readFileSync(localFile);
    const actualSha = sha256(bytes);
    const dimensions = pngDimensions(bytes);
    const isV2 = auditPlanRef.startsWith("male-v2");
    // The C2PA audit stores a filename-oriented suffix on this one planRef;
    // active state and the V2 prompt pack are the canonical binding.
    const planRef =
      auditEntry.pendingC2paAudit || v2PromptByPlan.has(auditPlanRef)
        ? auditPlanRef
        : isV2
          ? `male-v2-20261107|${auditPlanRef
              .split("|")
              .slice(0, -1)
              .join("|")
              .replace(/^male-v2_/, "male_v2_")}`
          : auditPlanRef;
    const manifestEntry = manifestByPlan.get(planRef);
    const oldPromptEntry = oldPromptByPlan.get(planRef);
    const v2PromptEntry = v2PromptByPlan.get(planRef);
    if (isV2 && v2PromptEntry === undefined)
      throw new Error(`V2 prompt pack has no canonical planRef for ${planRef}`);
    const expectedSha = stringValue(auditEntry.sha256After);
    if (expectedSha !== actualSha) throw new Error(`SHA mismatch for ${planRef}`);
    if (manifestEntry && stringValue(manifestEntry.sha256) !== actualSha)
      throw new Error(`manifest SHA mismatch for ${planRef}`);

    const sourcePromptPath = isV2 ? V2_PROMPT_PACK_PATH : MALE_PROMPT_PACK_PATH;
    const promptEntry = isV2 ? v2PromptEntry : oldPromptEntry;
    const promptVersion = stringValue(promptEntry?.promptVersion);
    const sourceConversationUrl =
      stringValue(auditEntry.sourceConversationUrl) ??
      stringValue(recoveryByPlan.get(planRef)?.conversationUrl) ??
      (auditEntry.pendingC2paAudit ? null : stringValue(activeTask.conversationUrl)) ??
      stringValue(manifestEntry?.conversationUrl);
    const declaredModel =
      stringValue(manifestEntry?.declaredModel) ??
      stringValue(activeTask.sourceModel) ??
      stringValue(auditEntry.sourceModel);
    const c2paGeneratedAt = stringValue(auditEntry.generatedAt);
    const c2paExternalTrust = recordValue(auditEntry.signature).externalTrustVerified === true;
    const candidateVisualStatus = stringValue(auditEntry.candidateVisualStatus) ?? "unknown";
    const formalApprovalGranted =
      recordValue(manifestEntry).formalApprovalGranted === true ||
      recordValue(activeTask).formalApprovalGranted === true;
    const sourceRefs = [
      sourceReference(AUDIT_PATH, auditPlanRef),
      sourceReference(sourcePromptPath, planRef),
      ...(manifestEntry ? [sourceReference(MALE_MANIFEST_PATH, planRef)] : []),
      ...(recoveryByPlan.has(planRef) ? [sourceReference(RECOVERY_PATH, planRef)] : []),
    ];
    const metadataCandidate = {
      altText: `男装全身穿搭候选图（${planRef}）`,
      sourceType: "ai_generated",
      generationMethod: "external_tool",
      declaredModel,
      promptVersion,
      generatedAt: c2paGeneratedAt,
      reproductionReference: sourceConversationUrl,
      sourceMaterialReferences: sourceRefs,
      rightsRecordIds: null,
      aiLabelStatus: stringValue(manifestEntry?.aiLabelStatus) ?? "pending",
    };
    const metadataGaps: Array<{ field: string; reason: string }> = [
      {
        field: "rightsRecordIds",
        reason: "没有真实权利记录或授权材料映射；不能生成 rights-* 占位 ID。",
      },
      {
        field: "planVersion",
        reason: "只凭本地 planRef/草稿不能确定不可变服务端方案版本；必须由真实 API 回读后填写。",
      },
      {
        field: "imageSlot",
        reason:
          "独立上传契约要求 required_primary/required_alternative/optional；本预检没有执行分类或日期绑定。",
      },
    ];
    if (!promptVersion)
      metadataGaps.push({ field: "promptVersion", reason: "本地来源未提供可核对的提示词版本。" });
    if (!sourceConversationUrl)
      metadataGaps.push({
        field: "reproductionReference",
        reason: "没有已保存的生成会话引用；不能用文件名或下载时间替代。",
      });
    if (!c2paGeneratedAt)
      metadataGaps.push({
        field: "generatedAt",
        reason: "C2PA 未提供 producer-declared created time；不能用下载时间或文件 mtime。",
      });

    const consistencyChecks = [
      check(expectedSha === actualSha, "auditShaEqualsLocalFileSha256"),
      check(
        stringValue(auditEntry.sourceSha256FromVisualRollup) === null ||
          stringValue(auditEntry.sourceSha256FromVisualRollup) === actualSha,
        "visualRollupShaMatchesWhenPresent",
      ),
      ...(isV2
        ? [
            check(stringValue(auditEntry.sha256After) === actualSha, "v2AuditSha256After"),
            check(recordValue(auditEntry.assetBinding).matches === true, "v2AuditHardBinding"),
            check(
              recordValue(auditEntry.signature).claimSignatureCryptographicallyVerified === true,
              "v2AuditCoseSignature",
            ),
            check(c2paGeneratedAt !== null, "v2AuditProducerDeclaredGeneratedAt"),
            check(v2PromptEntry !== undefined, "v2PromptPackCanonicalPlanRef"),
          ]
        : []),
    ];

    return {
      planRef,
      sourceAuditPlanRef: auditPlanRef === planRef ? null : auditPlanRef,
      candidateVisualStatus,
      readyForExecute: false,
      formalApprovalGranted,
      formalGalleryImported: false,
      localFile,
      sha256: actualSha,
      mimeType: "image/png",
      width: dimensions.width,
      height: dimensions.height,
      bytes: bytes.byteLength,
      underUpload8MiBLimit: bytes.byteLength <= 8 * 1024 * 1024,
      sourceProvider: isV2
        ? (stringValue(recordValue(v2PromptEntry?.generation).provider) ??
          stringValue(activeTask.provider))
        : "ChatGPT web Pro",
      sourceConversationUrl,
      sourcePromptPack: sourcePromptPath,
      sourcePromptVersion: promptVersion,
      producerDeclaredModel: stringValue(auditEntry.sourceModel),
      producerDeclaredGeneratedAt: c2paGeneratedAt,
      producerDeclaredGeneratedAtMeaning: stringValue(auditEntry.generatedAtMeaning),
      c2pa: {
        hardBindingVerified: recordValue(auditEntry.assetBinding).matches === true,
        assertionHashesVerified:
          arrayValue(auditEntry.assertionHashChecks).length > 0 &&
          arrayValue(auditEntry.assertionHashChecks).every(
            (item) => recordValue(item).hashOfJumbfContentMatches === true,
          ),
        coseSignatureVerified:
          recordValue(auditEntry.signature).claimSignatureCryptographicallyVerified === true,
        externalTrustVerified: c2paExternalTrust,
        trustBoundary:
          "可登记 producer-declared generatedAt；external trust=false，未验证外部根信任/撤销。",
      },
      metadataCandidate,
      planVersion: null,
      imageSlot: null,
      rightsRecordIds: null,
      sourceMaterialReferences: sourceRefs,
      metadataGaps,
      consistencyChecks,
      nextAction: isV2
        ? "先完成人工视觉/权利/AI标识审核；随后真实API回读并映射planVersion，分配槽位与真实rightsRecordIds，再另行生成上传请求。"
        : "先保留C2PA声明时间和本地来源证据；随后完成人工视觉/权利/AI标识审核，真实API回读planVersion并分配槽位后再上传。",
    };
  });

  const v2Entries = entries.filter((entry) => String(entry.planRef).startsWith("male-v2"));
  const v2Consistency = v2Entries.map((entry) => ({
    planRef: entry.planRef,
    sha256: entry.sha256,
    producerDeclaredGeneratedAt: entry.producerDeclaredGeneratedAt,
    allChecksPassed: (entry.consistencyChecks as Array<{ passed: boolean }>).every(
      (item) => item.passed,
    ),
    checks: entry.consistencyChecks,
  }));
  const activeStateLedgerEntry = entries.find(
    (entry) => entry.planRef === stringValue(activeTask.planRef),
  );
  const allLocalChecksPassed = entries.every((entry) =>
    (entry.consistencyChecks as Array<{ passed: boolean }>).every((item) => item.passed),
  );
  const duplicateValues = (values: string[]): string[] => [
    ...new Set(values.filter((value, index) => values.indexOf(value) !== index)),
  ];
  const duplicateSha256 = duplicateValues(entries.map((entry) => String(entry.sha256)));
  const duplicateFileNames = duplicateValues(
    entries.map((entry) => String(entry.localFile).split("/").at(-1) ?? ""),
  );
  const duplicatePlanRefs = duplicateValues(entries.map((entry) => String(entry.planRef)));
  return {
    schemaVersion: 1,
    preflightId: "gallery-import-preflight-ledger-20261107",
    createdOn: "2026-11-07",
    status: "local_read_only_metadata_ledger_not_imported",
    readyForExecute: false,
    scope:
      "male旧10张+C2PA审计新V2首/二/三/四/五/六/七/八/九/十/十一/十二/十三/十四/十五/十六/十七/十八/十九/二十/二十一/二十二/二十三/二十四/二十五/二十六/二十七/二十八/二十九/三十/三十一/三十二/三十三/三十四图共44张的本地入库前置；未调用HTTP、数据库、浏览器或图片生成。",
    endpointAfterGates: "POST /admin/api/v1/outfit-images",
    endpointContract: {
      independentGalleryUploadRequiredMultipartFields: ["file", "metadata"],
      draftBoundUploadRequiredMultipartFields: ["file", "imageSlot", "metadata"],
      imageSlotNote:
        "独立图库 POST /admin/api/v1/outfit-images 不接收 imageSlot；imageSlot 是日期/槽位选用与查询语义。不要把草稿上传契约的 imageSlot 混入独立图库上传。",
      aiRequiredMetadata: [
        "declaredModel",
        "promptVersion",
        "generatedAt",
        "reproductionReference",
      ],
      unresolvedMustRemainNull: ["rightsRecordIds", "planVersion", "imageSlot"],
    },
    sourceFiles: [
      AUDIT_PATH,
      MALE_MANIFEST_PATH,
      MALE_PROMPT_PACK_PATH,
      V2_PROMPT_PACK_PATH,
      MALE_DRAFT_PATH,
      FEMALE_DRAFT_PATH,
      ACTIVE_STATE_PATH,
      RECOVERY_PATH,
    ],
    sourceSha256: Object.fromEntries(
      [
        AUDIT_PATH,
        MALE_MANIFEST_PATH,
        MALE_PROMPT_PACK_PATH,
        V2_PROMPT_PACK_PATH,
        MALE_DRAFT_PATH,
        FEMALE_DRAFT_PATH,
        ACTIVE_STATE_PATH,
        RECOVERY_PATH,
      ].map((path) => [path, sha256(readFileSync(path))]),
    ),
    catalogueDrafts: {
      male: {
        path: MALE_DRAFT_PATH,
        batchId: stringValue(maleDraft.batchId),
        planCount: arrayValue(maleDraft.plans).length,
        status: stringValue(maleDraft.status),
        formalImported: false,
      },
      female: {
        path: FEMALE_DRAFT_PATH,
        batchId: stringValue(femaleDraft.batchId),
        planCount: arrayValue(femaleDraft.plans).length,
        status: stringValue(femaleDraft.status),
        formalImported: false,
      },
    },
    counts: {
      entries: entries.length,
      oldEntries: entries.filter((entry) => !String(entry.planRef).startsWith("male-v2")).length,
      v2Entries: entries.filter((entry) => String(entry.planRef).startsWith("male-v2")).length,
      readyForExecute: entries.filter((entry) => entry.readyForExecute === true).length,
      externalTrustVerified: entries.filter(
        (entry) => recordValue(entry.c2pa).externalTrustVerified === true,
      ).length,
    },
    v2ImageConsistency: v2Consistency,
    currentActiveStateComparison: {
      path: ACTIVE_STATE_PATH,
      currentPlanRef: stringValue(activeTask.planRef),
      currentImageSha256: stringValue(activeTask.imageSha256),
      currentGeneratedAt: stringValue(activeTask.generatedAt),
      currentStatus: stringValue(activeTask.status),
      downloaded: activeTask.downloaded === true,
      foundInLedger: activeStateLedgerEntry !== undefined,
      ledgerEntryReadyForExecute: activeStateLedgerEntry?.readyForExecute ?? false,
      shaMatchesLedger: activeStateLedgerEntry?.sha256 === stringValue(activeTask.imageSha256),
      boundFileMatchesLedger:
        activeStateLedgerEntry?.localFile ===
        (stringValue(activeTask.boundFile) ? absolute(stringValue(activeTask.boundFile)!) : null),
      note:
        activeStateLedgerEntry !== undefined &&
        activeStateLedgerEntry.sha256 === stringValue(activeTask.imageSha256)
          ? "当前 active-generation-state 指向44条 ledger 中的一张 V2；它已下载且可与记录对上，但仍不可执行，planVersion/rightsRecordIds/imageSlot 保持 null。"
          : "当前 active-generation-state 已转到44条 ledger 之外的下一张任务；本 ledger 保留旧10+V2首/二/三/四/五/六/七/八/九/十/十一/十二/十三/十四/十五/十六/十七/十八/十九/二十/二十一/二十二/二十三/二十四/二十五/二十六/二十七/二十八/二十九/三十/三十一/三十二/三十三/三十四的不可变本地证据，不把新 pending 任务算入44张。",
    },
    conflictChecks: {
      duplicateSha256,
      duplicateFileNames,
      duplicatePlanRefs,
      allSourceFilesUnique:
        duplicateSha256.length === 0 &&
        duplicateFileNames.length === 0 &&
        duplicatePlanRefs.length === 0,
    },
    localEvidenceChecks: {
      allLocalChecksPassed,
      noApiDbBrowserCalled: true,
      generatedAtPolicy: "仅登记C2PA producer-declared created time；不把它写成独立可信时钟。",
    },
    entries,
    nextActions: [
      "人工审核每张图的颜色/文案一致性、人物与衣物完整性、权利与身份风险、移动端/微信预览和AI标识。",
      "为每张图补真实 rightsRecordIds；不能用 pending 占位字符串冒充材料。",
      "在正式导入前由管理员客户端真实读取服务端方案列表，按 planRef/签名映射不可变 planVersion；不把 planRef、模板 ref 或草稿 ref 当作 planVersion。",
      "明确 required_primary/required_alternative/optional 槽位和幂等键后，再单独生成可执行上传请求。",
      "female V2 当前同样只有111条离线草案，本 ledger 未虚构任何女装图片或导入状态。",
    ],
  };
}

function markdown(ledger: GalleryImportPreflightLedger): string {
  const mdCell = (value: string): string => value.replaceAll("|", "\\|");
  const rows = ledger.entries
    .map((entry) => {
      const c2pa = recordValue(entry.c2pa);
      const sha = stringValue(entry.sha256) ?? "";
      const shortSha = sha.slice(0, 12);
      const gaps = arrayValue(entry.metadataGaps)
        .map((gap) => stringValue(recordValue(gap).field))
        .filter(Boolean)
        .join(", ");
      return `| ${mdCell(String(entry.planRef))} | ${shortSha}… | ${stringValue(entry.producerDeclaredGeneratedAt) ?? "null"} | ${c2pa.externalTrustVerified === true ? "true" : "false"} | ${stringValue(entry.planVersion) ?? "null"} | false | ${gaps} |`;
    })
    .join("\n");
  const v2Entries = arrayValue(ledger.v2ImageConsistency);
  const active = recordValue(ledger.currentActiveStateComparison);
  return `# Gallery import preflight ledger

日期：2026-11-07。范围：male V2 首/二/三/四/五/六/七/八/九/十/十一/十二/十三/十四/十五/十六/十七/十八/十九/二十/二十一/二十二/二十三/二十四/二十五/二十六/二十七/二十八/二十九/三十/三十一/三十二/三十三/三十四图加旧10张已下载 PNG，共44张。此文件由只读脚本生成；没有调用 API、数据库、浏览器或生图服务。

- **readyForExecute：** \`false\`（44/44）
- **正式图库导入：** 未执行
- **C2PA 时间：** 可登记 producer-declared \`generatedAt\`；每张 \`externalTrustVerified=false\`，不能表述为独立可信生成时间。
- **rightsRecordIds：** 全部 \`null\`，没有伪造占位 ID。
- **planVersion：** 全部 \`null\`，必须真实服务端回读后填写。

| planRef | 文件 SHA256（前12位） | producer-declared generatedAt | external trust | planVersion | readyForExecute | 当前阻塞字段 |
|---|---|---|---|---|---|---|
${rows}

## male V2 三十四张一致性

- ${v2Entries.map((value) => `\`${String(recordValue(value).planRef)}\`：SHA \`${String(recordValue(value).sha256)}\`，producer-declared generatedAt \`${String(recordValue(value).producerDeclaredGeneratedAt)}\`，C2PA/SHA/提示词绑定：**${recordValue(value).allChecksPassed === true ? "通过" : "未通过"}**`).join("\n- ")}
- 当前 active-generation-state：\`${String(active.currentPlanRef ?? "null")}\`，SHA \`${String(active.currentImageSha256 ?? "null")}\`，状态 \`${String(active.currentStatus ?? "null")}\`，已下载：**${active.downloaded === true ? "是" : "否"}**；与 ledger 44 条记录的 planRef/SHA/文件路径匹配：**${active.foundInLedger === true && active.shaMatchesLedger === true && active.boundFileMatchesLedger === true ? "是" : "否"}**。
- C2PA 硬绑定、断言哈希和 COSE 签名属于本地密码学校验；外部根信任和撤销仍未验证。

## 重复与来源冲突

- 重复 SHA256：**${arrayValue(ledger.conflictChecks && recordValue(ledger.conflictChecks).duplicateSha256).length === 0 ? "无" : JSON.stringify(recordValue(ledger.conflictChecks).duplicateSha256)}**。
- 重复文件名：**${arrayValue(ledger.conflictChecks && recordValue(ledger.conflictChecks).duplicateFileNames).length === 0 ? "无" : JSON.stringify(recordValue(ledger.conflictChecks).duplicateFileNames)}**。
- 重复 canonical planRef：**${arrayValue(ledger.conflictChecks && recordValue(ledger.conflictChecks).duplicatePlanRefs).length === 0 ? "无" : JSON.stringify(recordValue(ledger.conflictChecks).duplicatePlanRefs)}**。

## API 入库前仍需完成

1. 完成人工视觉、权利、AI 标识及移动端/微信预览审核。
2. 补真实 rightsRecordIds；不能把 pending 字符串当成权利材料。
3. 通过真实 API 读取方案，按 planRef/签名映射不可变 planVersion。
4. 明确图片槽位与幂等键，之后再生成上传请求。

male V2 与 female V2 均保留离线 111 条草案状态；本 ledger 不把草案或候选图写成正式男女推荐。
`;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  const ledger = buildGalleryImportPreflight();
  writeFileSync(OUTPUT_JSON_PATH, `${JSON.stringify(ledger, null, 2)}\n`);
  writeFileSync(OUTPUT_MD_PATH, markdown(ledger));
  console.log(`wrote ${OUTPUT_JSON_PATH}`);
  console.log(`wrote ${OUTPUT_MD_PATH}`);
}

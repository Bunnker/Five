/**
 * Build a read-only execution gate and API readback template from the local
 * gallery-import ledger. This script never calls HTTP, PostgreSQL, a browser,
 * or a provider; it only reads local JSON and writes review artifacts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

type JsonRecord = Record<string, unknown>;
const ROOT = resolve(dirname(__filename), "../../..");
const RESEARCH = join(ROOT, "output/research/gender-lifestyle-20261026");
const LEDGER_PATH = join(RESEARCH, "gallery-import-preflight-ledger-20261107.json");
const JSON_OUT = join(RESEARCH, "gallery-import-execution-preflight-20261107.json");
const MD_OUT = join(RESEARCH, "gallery-import-execution-preflight-20261107.md");
const readJson = (path: string): JsonRecord => JSON.parse(readFileSync(path, "utf8")) as JsonRecord;
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const rec = (value: unknown): JsonRecord =>
  typeof value === "object" && value !== null ? (value as JsonRecord) : {};
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

function build(): JsonRecord {
  const ledger = readJson(LEDGER_PATH);
  const entries = arr(ledger.entries).map(rec);
  const mappings = entries.map((entry) => {
    const metadata = rec(entry.metadataCandidate);
    const planRef = str(entry.planRef);
    return {
      local: {
        planRef,
        sourceAuditPlanRef: entry.sourceAuditPlanRef ?? null,
        localFile: entry.localFile ?? null,
        sha256: entry.sha256 ?? null,
        mimeType: entry.mimeType ?? null,
        width: entry.width ?? null,
        height: entry.height ?? null,
        producerDeclaredGeneratedAt: entry.producerDeclaredGeneratedAt ?? null,
        c2paExternalTrustVerified: rec(entry.c2pa).externalTrustVerified === true,
      },
      prefilledUploadMetadata: {
        altText: metadata.altText ?? null,
        sourceType: metadata.sourceType ?? null,
        generationMethod: metadata.generationMethod ?? null,
        declaredModel: metadata.declaredModel ?? null,
        promptVersion: metadata.promptVersion ?? null,
        generatedAt: metadata.generatedAt ?? null,
        reproductionReference: metadata.reproductionReference ?? null,
        sourceMaterialReferences: metadata.sourceMaterialReferences ?? [],
        rightsRecordIds: null,
        aiLabelStatus: metadata.aiLabelStatus ?? "pending",
      },
      serverReadback: {
        plan: {
          listEndpoint: "GET /admin/api/v1/outfit-plans",
          detailEndpoint: "GET /admin/api/v1/outfit-plans/{planVersion}",
          planRef,
          planVersion: null,
          templateVersion: null,
          signature: null,
          definitionExactMatch: null,
          createdAt: null,
          readbackRequired: true,
          matchRule:
            "分页读取全部 OutfitPlanPage.items；按本地 planRef 对应的完整 definition/signature 核对。不得把 planRef、templateRef 或 draft ref 当作 planVersion。",
        },
        rights: {
          rightsRecordIds: null,
          evidenceReferences: [],
          status: "missing_real_rights_record",
          readbackRule:
            "当前 OpenAPI 没有把 rightsRecordIds 解析为可由服务端生成的字段；必须先取得真实受控权利记录引用，不能用 C2PA、会话 URL 或 rights-pending 占位值替代。",
        },
        imageSlot: {
          value: null,
          uploadContract: "independent_gallery_upload_does_not_accept_imageSlot",
          laterUseContract:
            "imageSlot is required by date-slot selection/listing semantics (required_primary|required_alternative|optional)",
          readbackRule: "由维护者在日期/频道选用阶段确定；不能从文件名、颜色或候选顺序推断。",
        },
        conversationReference: {
          reproductionReference: metadata.reproductionReference ?? null,
          status: metadata.reproductionReference ? "locally_evidenced" : "missing",
          readbackRule:
            "AI 上传契约要求 reproductionReference 非空；只能填写已保存的真实会话、任务或等价重现引用。",
        },
        uploadReceipt: {
          endpoint: "POST /admin/api/v1/outfit-images",
          assetId: null,
          reused: null,
          requestId: null,
          idempotencyKey: null,
          uploadExecuted: false,
        },
        profile: {
          getEndpoint: "GET /admin/api/v1/outfit-images/{assetId}",
          saveEndpoint: "PUT /admin/api/v1/outfit-images/{assetId}",
          assetId: null,
          etag: null,
          revision: null,
          confirmed: null,
          reuseEnabled: null,
          definition: {
            planVersions: [null],
            parts: null,
            scenario: null,
            applicableMonths: null,
            weight: null,
            composition: "full_body",
            imageGroupId: null,
            note: null,
          },
          saveExecuted: false,
        },
        inspection: {
          getEndpointTemplate: "GET /admin/api/v1/outfit-images/{assetId}/inspections",
          reviewStatus: "pending",
          rightsStatus: "pending",
          aiLabelStatus: metadata.aiLabelStatus ?? "pending",
          manualReview: null,
          inspectionWriteExecuted: false,
        },
      },
      blockers: [
        "真实服务端 planVersion/templateVersion/signature 尚未回读",
        "真实 rightsRecordIds 与权利材料尚未建立",
        "imageSlot 尚未由日期/频道选用阶段确定；独立图库上传本身不接受该字段",
        ...(metadata.reproductionReference ? [] : ["该 AI 素材没有已保存 reproductionReference"]),
        "人工六项图片检查、AI 标识完成状态和移动端/微信预览尚未登记",
        "上传幂等键、assetId、profile revision/ETag 尚未产生",
      ],
      readyForExecute: false,
      nextAction:
        "按批次逐张完成只读 API plan 回读和权利记录准备；全部字段闭合后才由授权维护者生成上传请求。",
    };
  });

  return {
    schemaVersion: 1,
    preflightId: "gallery-import-execution-preflight-20261107",
    createdOn: "2026-11-07",
    status: "readback_template_only_no_upload_no_database_write",
    readyForExecute: false,
    scope:
      "第一批44张候选：旧10张 + male V2 首/二/三/四/五/六/七/八/九/十/十一/十二/十三/十四/十五/十六/十七/十八/十九/二十/二十一/二十二/二十三/二十四/二十五/二十六/二十七/二十八/二十九/三十/三十一/三十二/三十三/三十四；只提供执行前阻塞清单和字段映射模板。",
    sourceLedger: LEDGER_PATH,
    endpointContract: {
      planList: {
        method: "GET",
        path: "/admin/api/v1/outfit-plans",
        pagination: "OutfitPlanPage.items + nextCursor; max 50 per page",
        requiredReadbackFields: [
          "planVersion",
          "templateVersion",
          "definition",
          "signature",
          "createdAt",
        ],
      },
      planDetail: {
        method: "GET",
        path: "/admin/api/v1/outfit-plans/{planVersion}",
        verifyFields: ["planVersion", "templateVersion", "definition", "signature", "createdAt"],
      },
      independentImageUpload: {
        method: "POST",
        path: "/admin/api/v1/outfit-images",
        multipartRequired: ["file", "metadata"],
        optional: ["Idempotency-Key", "X-CSRF-Token"],
        doesNotAccept: ["fortuneDate", "draftId", "imageSlot"],
        responseReadback: [
          "asset.assetId",
          "asset.sha256",
          "asset.reviewStatus",
          "asset.rightsStatus",
          "asset.aiLabelStatus",
          "asset.manualReview",
          "previewUrl",
          "reused",
          "X-Request-Id",
        ],
      },
      imageProfile: {
        get: "GET /admin/api/v1/outfit-images/{assetId}",
        save: "PUT /admin/api/v1/outfit-images/{assetId}",
        saveRequired: ["definition", "confirmed", "reuseEnabled", "reason"],
        definitionRequiredForConfirmed: [
          "planVersions",
          "parts",
          "scenario",
          "applicableMonths",
          "weight",
          "composition",
          "imageGroupId",
          "note",
        ],
        concurrency: ["If-Match", "ETag", "Idempotency-Key", "X-CSRF-Token"],
      },
      inspection: {
        get: "GET /admin/api/v1/outfit-images/{assetId}/inspections",
        requiredManualChecks: [
          "colorAndCopyConsistency",
          "garmentAndPersonIntegrity",
          "rightsAndIdentityRisk",
          "scenarioAndImitability",
          "mobileAndWechatPreview",
          "aiLabelCompliance",
        ],
        approvalRule:
          "六项检查通过、rightsStatus=cleared、AI 素材 aiLabelStatus=complete 后才可形成复用资格。",
      },
      dateSelection: {
        field: "imageSlot",
        values: ["required_primary", "required_alternative", "optional"],
        request:
          "SelectDayOutfitRequest.planVersion + assetId + allowRecentReuse + reason（另含 audience 时必须对应频道草稿）",
        rule: "先有真实 planVersion 和已分类 assetId，再做日期/频道槽位选用；不能用独立图库上传字段提前伪造。",
      },
    },
    blockingChecklist: [
      {
        id: "plan-readback",
        blocking: true,
        status: "missing",
        evidenceRequired:
          "完整分页 OutfitPlanPage + 逐条 GET /outfit-plans/{planVersion}；definition/signature 与本地 planRef 对应方案一致。",
      },
      {
        id: "rights-records",
        blocking: true,
        status: "missing",
        evidenceRequired: "每张真实 rightsRecordIds 及受控权利材料引用；不能用占位 ID。",
      },
      {
        id: "reproduction-reference",
        blocking: true,
        status: "partial",
        evidenceRequired: "每张 AI 图的真实会话/任务重现引用；第四、第五张当前缺失。",
      },
      {
        id: "image-slot",
        blocking: true,
        status: "unassigned",
        evidenceRequired:
          "日期/频道选用时确定 required_primary/required_alternative/optional；独立上传接口不接收此字段。",
      },
      {
        id: "manual-inspection",
        blocking: true,
        status: "missing",
        evidenceRequired:
          "六项人工检查、rightsStatus=cleared、AI 标识完成；保留 inspectionId、ETag、操作者和时间。",
      },
      {
        id: "upload-reconciliation",
        blocking: true,
        status: "not_started",
        evidenceRequired:
          "每张 idempotency key、HTTP 状态、X-Request-Id、assetId、sha256、reused 和回读结果。",
      },
      {
        id: "profile-classification",
        blocking: true,
        status: "not_started",
        evidenceRequired:
          "PUT profile 的 planVersions、parts、scenario、月份、weight、composition、imageGroupId；保存后回读 revision/ETag/reuseEligibility。",
      },
      {
        id: "public-selection",
        blocking: true,
        status: "not_started",
        evidenceRequired:
          "日期/频道选择前重新验证 planVersion、槽位、颜色、安全资格和近期复用；不得把上传成功当公开推荐。",
      },
    ],
    entries: mappings,
    counts: {
      entries: mappings.length,
      readyForExecute: mappings.filter((entry) => entry.readyForExecute === true).length,
      planVersionResolved: 0,
      rightsRecordIdsResolved: 0,
      imageSlotResolved: 0,
      uploadExecuted: 0,
    },
    noExternalActionPerformed: true,
  };
}

function markdown(doc: JsonRecord): string {
  const entries = arr(doc.entries).map(rec);
  const rows = entries
    .map((entry) => {
      const local = rec(entry.local);
      const metadata = rec(entry.prefilledUploadMetadata);
      const blockers = arr(entry.blockers).map(String).join("；");
      return `| ${String(local.planRef).replaceAll("|", "\\|")} | ${String(local.sha256).slice(0, 12)}… | ${String(local.producerDeclaredGeneratedAt)} | ${metadata.reproductionReference ? "有" : "缺失"} | null | null | null | false | ${blockers} |`;
    })
    .join("\n");
  const contract = rec(doc.endpointContract);
  const checklist = arr(doc.blockingChecklist)
    .map((item) => {
      const value = rec(item);
      return `| ${value.id} | ${value.blocking ? "是" : "否"} | ${value.status} | ${value.evidenceRequired} |`;
    })
    .join("\n");
  return `# 正式图库导入执行前置与 API 回读模板

日期：2026-11-07。范围：旧10张 + male V2 首/二/三/四/五/六/七/八/九/十/十一/十二/十三/十四/十五/十六/十七/十八/十九/二十/二十一/二十二/二十三/二十四/二十五/二十六/二十七/二十八/二十九/三十/三十一/三十二/三十三/三十四，共44张。本文档只读取本地 ledger 和冻结 OpenAPI 契约，没有上传、写数据库、调用浏览器或外部服务。

- **readyForExecute：** \`false\`（44/44）
- **planVersion：** 0/14 已解析
- **rightsRecordIds：** 0/14 已闭合
- **imageSlot：** 0/14 已确定
- **上传执行：** 0/14
- **外部 C2PA 信任：** 未验证；producer-declared generatedAt 只能作为来源元数据登记

## 关键契约边界

- 独立图库上传是 \`POST /admin/api/v1/outfit-images\`，multipart 必填只有 \`file + metadata\`；它不接收 \`fortuneDate\`、\`draftId\` 或 \`imageSlot\`。
- 草稿绑定上传才使用 \`file + imageSlot + metadata\`，不能把该契约混入独立图库流程。
- \`rightsRecordIds\` 是 AI 上传 metadata 的必填数组，至少一个真实受控 ID；C2PA、会话 URL、本地 SHA 和 \`rights-pending-*\` 都不能替代它。
- \`planVersion\` 来自服务端 \`OutfitPlan\` 的不可变版本；必须分页读取 \`GET /admin/api/v1/outfit-plans\`，再用详情 GET 核对 \`definition/signature/templateVersion\`。
- 上传成功只得到 \`assetId\` 和 pending 素材，不代表分类、检查、复用资格或公开推荐已经完成。

## 阻塞清单

| 阻塞项 | 阻塞 | 状态 | 需要的证据 |
|---|---|---|---|
${checklist}

## 14 张逐张映射模板

| planRef | SHA256（前12位） | producer-declared generatedAt | 会话引用 | planVersion | rightsRecordIds | imageSlot | readyForExecute | 阻塞 |
|---|---|---|---|---|---|---|---|---|
${rows}

## 执行前的只读回读顺序

1. 读取全部 OutfitPlanPage，按完整方案定义和 signature 建立本地 planRef → server planVersion 映射。
2. 对每个映射再 GET \`/admin/api/v1/outfit-plans/{planVersion}\`，确认 signature、templateVersion、definition 未漂移。
3. 为每张图取得真实 rightsRecordIds 和受控材料引用；缺失就停在这里。
4. 补齐 AI 图的真实 reproductionReference；当前第四、第五张仍缺会话引用。
5. 维护者明确日期/频道槽位；独立图库 POST 不提前写 imageSlot。
6. 获得授权后才生成独立上传请求；为每张保存 idempotency key、X-Request-Id、assetId 和 sha256 回读。
7. 上传后 GET 素材资料，再保存 profile 分类；确认 revision/ETag、planVersions、parts、scenario、月份、weight、composition 和 reuseEligibility。
8. 完成六项人工检查、rightsStatus=cleared、AI 标识 complete，最后才进入日期/频道 SelectDayOutfit 选用。

当前文档没有执行上述写入步骤。
`;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  const doc = build();
  writeFileSync(JSON_OUT, `${JSON.stringify(doc, null, 2)}\n`);
  writeFileSync(MD_OUT, markdown(doc));
  console.log(`wrote ${JSON_OUT}`);
  console.log(`wrote ${MD_OUT}`);
}

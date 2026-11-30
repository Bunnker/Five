// Generated from docs/api/openapi.yaml. Do not edit by hand.
export const OUTFIT_LIBRARY_SCHEMA = {
  "$id": "https://five.invalid/outfit-library-contract",
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$defs": {
    "AdminContentVersion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "contentVersion",
        "fortuneDate",
        "state",
        "lifecycleRevision",
        "activeContentVersion",
        "snapshot",
        "preflightChecks",
        "masterReviewEvidence"
      ],
      "properties": {
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "state": {
          "$ref": "#/$defs/ContentState"
        },
        "lifecycleRevision": {
          "$ref": "#/$defs/LifecycleRevision"
        },
        "activeContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "snapshot": {
          "$ref": "#/$defs/DraftModules"
        },
        "preflightChecks": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/PreflightCheck"
          }
        },
        "masterReviewEvidence": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/MasterReviewEvidence"
          }
        }
      }
    },
    "AdminDayConcurrency": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "activeContentVersion",
        "lifecycleRevision",
        "scheduleSlotRevision"
      ],
      "properties": {
        "activeContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "lifecycleRevision": {
          "type": "integer",
          "minimum": 0
        },
        "scheduleSlotRevision": {
          "type": "integer",
          "minimum": 0
        }
      }
    },
    "AdminDayDetail": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "requestContext",
        "publicContentContext",
        "nextOperationalBoundaryAt",
        "summary",
        "previewSource",
        "preview",
        "previewRequestContext",
        "previewPublicContentContext",
        "editableSelectionKeys",
        "readonlySelectionKeys",
        "concurrency"
      ],
      "properties": {
        "requestContext": {
          "$ref": "#/$defs/RequestContext"
        },
        "publicContentContext": {
          "$ref": "#/$defs/PublicContentContext"
        },
        "nextOperationalBoundaryAt": {
          "$ref": "#/$defs/ZonedDateTime",
          "description": "下一次运营刷新边界，只能是下一公开内容日的 prepareBy 或 18:00 公开生效时刻，不表示 23:00 命理换日或普通时辰边界。"
        },
        "summary": {
          "$ref": "#/$defs/AdminDaySummary"
        },
        "previewSource": {
          "type": "string",
          "enum": [
            "published",
            "scheduled",
            "approved",
            "draft",
            "none"
          ]
        },
        "preview": {
          "description": "后台展示投影；图片 URL 必须使用需要后台会话的同源预览接口，不得把尚未公开的排期或草稿素材暴露为公共图片 URL。",
          "oneOf": [
            {
              "$ref": "#/$defs/AdminPreviewDailyContent"
            },
            {
              "type": "null"
            }
          ]
        },
        "previewRequestContext": {
          "$ref": "#/$defs/RequestContext"
        },
        "previewPublicContentContext": {
          "$ref": "#/$defs/PublicContentContext",
          "description": "服务端基于 previewRequestContext 解析的预览公开交付上下文，客户端不得自行计算 servedFortuneDate 或 advancedFromCivilDate。"
        },
        "editableSelectionKeys": {
          "type": "array",
          "uniqueItems": true,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          }
        },
        "readonlySelectionKeys": {
          "type": "array",
          "uniqueItems": true,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          }
        },
        "concurrency": {
          "$ref": "#/$defs/AdminDayConcurrency"
        }
      }
    },
    "AdminDayRelation": {
      "type": "string",
      "enum": [
        "current",
        "next",
        "future",
        "past"
      ]
    },
    "AdminDaySummary": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "relation",
        "effectiveFrom",
        "effectiveTo",
        "prepareBy",
        "dayElement",
        "dayElementLabel",
        "primaryColors",
        "operationalStatus",
        "requiredImages",
        "optionalImageStatus",
        "previewAvailable",
        "issueCodes",
        "lifecycleRevision",
        "scheduleSlotRevision",
        "updatedAt"
      ],
      "properties": {
        "outfitProgress": {
          "$ref": "#/$defs/AdminOutfitProgress"
        },
        "colorBasis": {
          "$ref": "#/$defs/PublicColorBasis"
        },
        "pendingCorrection": {
          "description": "同日期尚未生效的订正，独立于展示版本；缺省表示旧服务未提供该信息，null 表示当前无待处理订正。",
          "oneOf": [
            {
              "$ref": "#/$defs/AdminPendingCorrection"
            },
            {
              "type": "null"
            }
          ]
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "relation": {
          "$ref": "#/$defs/AdminDayRelation"
        },
        "effectiveFrom": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "effectiveTo": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "prepareBy": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "dayElement": {
          "description": "原始历法五行；展示版本的配色依据由 colorBasis 提供，不能用未生效订正替代。",
          "$ref": "#/$defs/ElementCode"
        },
        "dayElementLabel": {
          "type": "string",
          "enum": [
            "木",
            "火",
            "土",
            "金",
            "水"
          ]
        },
        "primaryColors": {
          "type": "array",
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/ColorRef"
          }
        },
        "operationalStatus": {
          "$ref": "#/$defs/AdminOperationalStatus"
        },
        "requiredImages": {
          "$ref": "#/$defs/RequiredImageReadiness"
        },
        "optionalImageStatus": {
          "$ref": "#/$defs/OptionalImageStatus"
        },
        "previewAvailable": {
          "type": "boolean"
        },
        "issueCodes": {
          "type": "array",
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/AdminIssueCode"
          }
        },
        "lifecycleRevision": {
          "type": "integer",
          "minimum": 0
        },
        "scheduleSlotRevision": {
          "type": "integer",
          "minimum": 0
        },
        "updatedAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "AdminDraftPreview": {
      "type": "object",
      "additionalProperties": false,
      "description": "由服务端从当前草稿快照生成的认证预览。draftId、draftRevision 必须与所在工作副本相同；\n上下文是目标日期的预览上下文，不是浏览器设备时间或当前公开访问的请求上下文。\ncontent 为 null 表示该快照尚不能形成完整预览；非空内容的日期必须与所在工作副本一致。\n仅用于后台展示，不参与发布授权。页面不得把它作为公开版本发送到分享或公开内容接口。\n",
      "required": [
        "draftId",
        "draftRevision",
        "content",
        "requestContext",
        "publicContentContext"
      ],
      "properties": {
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "content": {
          "oneOf": [
            {
              "$ref": "#/$defs/AdminPreviewDailyContent"
            },
            {
              "type": "null"
            }
          ]
        },
        "requestContext": {
          "$ref": "#/$defs/RequestContext"
        },
        "publicContentContext": {
          "$ref": "#/$defs/PublicContentContext"
        }
      }
    },
    "AdminImageAsset": {
      "type": "object",
      "additionalProperties": false,
      "allOf": [
        {
          "$ref": "#/$defs/ImageSourceAndGenerationMetadata"
        }
      ],
      "required": [
        "assetId",
        "fileUrl",
        "width",
        "height",
        "mediaType",
        "altText",
        "sha256",
        "sourceType",
        "generationMethod",
        "declaredModel",
        "promptVersion",
        "generatedAt",
        "reproductionReference",
        "sourceMaterialReferences",
        "manualReview",
        "reviewStatus",
        "rightsStatus",
        "aiLabelStatus",
        "rightsRecordIds"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "fileUrl": {
          "oneOf": [
            {
              "type": "string",
              "format": "uri"
            },
            {
              "type": "null"
            }
          ],
          "description": "可为空；无独立存储URL的素材在合法发布引用后通过既有公开图片接口交付。此字段非空不替代检查或发布授权。"
        },
        "width": {
          "type": "integer",
          "minimum": 1
        },
        "height": {
          "type": "integer",
          "minimum": 1
        },
        "mediaType": {
          "type": "string",
          "enum": [
            "image/avif",
            "image/webp",
            "image/jpeg",
            "image/png"
          ]
        },
        "altText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": "\\S"
        },
        "sha256": {
          "type": "string",
          "pattern": "^[a-f0-9]{64}$"
        },
        "sourceType": {
          "type": "string",
          "enum": [
            "licensed",
            "ai_generated",
            "fallback_template"
          ]
        },
        "generationMethod": {
          "$ref": "#/$defs/ImageGenerationMethod"
        },
        "declaredModel": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "promptVersion": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "generatedAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "reproductionReference": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 500,
              "pattern": "\\S"
            },
            {
              "type": "null"
            }
          ],
          "description": "AI 素材的随机种子、任务编号或等价重现引用；非 AI 素材可以为空。"
        },
        "sourceMaterialReferences": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500,
            "pattern": "\\S"
          },
          "description": "来源文件、许可材料或生成输入的受控引用，不返回到公共接口。"
        },
        "manualReview": {
          "oneOf": [
            {
              "$ref": "#/$defs/ImageManualReview"
            },
            {
              "type": "null"
            }
          ]
        },
        "reviewStatus": {
          "$ref": "#/$defs/ImageReviewStatus"
        },
        "rightsStatus": {
          "$ref": "#/$defs/ImageRightsStatus"
        },
        "aiLabelStatus": {
          "$ref": "#/$defs/AiLabelStatus"
        },
        "rightsRecordIds": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/OpaqueId"
          }
        }
      },
      "description": "`sourceType=ai_generated` 或 `generationMethod` 为 `codex`、`relay`、`external_tool` 时，\n`declaredModel`、`promptVersion`、`generatedAt` 与 `reproductionReference` 必须非空。\n`reviewStatus=approved` 时 `manualReview` 必须存在且六项检查全部为 `passed`；只有\n`fileUrl` 非空的已批准素材才可进入当前交付投影。\n"
    },
    "AdminIssueCode": {
      "type": "string",
      "enum": [
        "DAILY_OUTFIT_INCOMPLETE",
        "CURRENT_CONTENT_UNAVAILABLE",
        "NEXT_DAY_OVERDUE",
        "REQUIRED_IMAGE_MISSING",
        "REQUIRED_IMAGE_GENERATION_FAILED",
        "CONTENT_GENERATION_FAILED",
        "AUTO_PUBLICATION_FAILED",
        "ACTIVE_VERSION_INCONSISTENT",
        "REQUIRED_IMAGE_DEGRADED",
        "SAFE_FALLBACK_EXHAUSTED"
      ]
    },
    "AdminOperationalStatus": {
      "type": "string",
      "description": "运营读模型状态，不新增或替代内容生命周期状态。",
      "enum": [
        "published_healthy",
        "published_degraded",
        "scheduled_ready",
        "preparing",
        "overdue",
        "generation_failed",
        "publication_failed",
        "missing",
        "invariant_broken"
      ]
    },
    "AdminOutfitProgress": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "source",
        "targetCount",
        "selectedCount",
        "pendingReviewCount",
        "missingSlots"
      ],
      "properties": {
        "source": {
          "type": "string",
          "enum": [
            "editing",
            "draft",
            "display",
            "none"
          ]
        },
        "targetCount": {
          "type": "integer",
          "const": 3
        },
        "selectedCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 3,
          "description": "当前来源中已选中的不同原图数量，包含待检查素材；停用图不计。"
        },
        "pendingReviewCount": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 0,
          "maximum": 3,
          "description": "已选图片中检查尚未通过的数量，不代表未配图；公开展示来源不提供检查事实时为 null。"
        },
        "missingSlots": {
          "type": "array",
          "uniqueItems": true,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/DailyImageSlot"
          }
        }
      }
    },
    "AdminPendingCorrection": {
      "type": "object",
      "additionalProperties": false,
      "description": "已存在的未生效编辑记录，不创建草稿、不预留图片、不续订编辑占用；终态 applied/abandoned 不返回。",
      "required": [
        "correctionId",
        "draftId",
        "correctionRevision",
        "draftRevision",
        "status",
        "canContinueEditing",
        "updatedAt"
      ],
      "properties": {
        "primaryColors": {
          "type": "array",
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/ColorRef"
          },
          "description": "编辑草稿自己的大吉色，与展示版本分开。"
        },
        "canContinueEditing": {
          "type": "boolean",
          "description": "订正为 open 且草稿尚未提交时可继续编辑；否则只能查看或处理生效状态。"
        },
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "correctionRevision": {
          "$ref": "#/$defs/DayCorrectionRevision"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "status": {
          "allOf": [
            {
              "$ref": "#/$defs/DayCorrectionStatus"
            },
            {
              "enum": [
                "open",
                "applying",
                "submitted"
              ]
            }
          ]
        },
        "colorBasis": {
          "$ref": "#/$defs/PublicColorBasis"
        },
        "updatedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        }
      }
    },
    "AdminPreviewDailyContent": {
      "type": "object",
      "additionalProperties": false,
      "description": "与每日公共内容共享业务字段，图片使用受保护的后台预览身份；不放宽公共图片URL契约。",
      "required": [
        "fortuneDate",
        "effectiveFrom",
        "effectiveTo",
        "calendar",
        "tiers",
        "balanceSuggestion",
        "outfitFormulas",
        "looks",
        "basis",
        "share",
        "versions"
      ],
      "properties": {
        "publicDaily": {
          "$ref": "#/$defs/DailyContent/properties/publicDaily"
        },
        "colorBasis": {
          "$ref": "#/$defs/DailyContent/properties/colorBasis"
        },
        "fortuneDate": {
          "$ref": "#/$defs/DailyContent/properties/fortuneDate"
        },
        "audience": {
          "$ref": "#/$defs/DailyContent/properties/audience"
        },
        "effectiveFrom": {
          "$ref": "#/$defs/DailyContent/properties/effectiveFrom"
        },
        "effectiveTo": {
          "$ref": "#/$defs/DailyContent/properties/effectiveTo"
        },
        "calendar": {
          "$ref": "#/$defs/DailyContent/properties/calendar"
        },
        "tiers": {
          "$ref": "#/$defs/DailyContent/properties/tiers"
        },
        "balanceSuggestion": {
          "$ref": "#/$defs/DailyContent/properties/balanceSuggestion"
        },
        "outfitFormulas": {
          "$ref": "#/$defs/DailyContent/properties/outfitFormulas"
        },
        "looks": {
          "type": "array",
          "minItems": 0,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/AdminPreviewLook"
          }
        },
        "basis": {
          "$ref": "#/$defs/DailyContent/properties/basis"
        },
        "share": {
          "$ref": "#/$defs/DailyContent/properties/share"
        },
        "versions": {
          "$ref": "#/$defs/DailyContent/properties/versions"
        }
      }
    },
    "AdminPreviewImageAsset": {
      "type": "object",
      "additionalProperties": false,
      "description": "认证后台投影的图片；同源预览路由保留会话保护，不能作为公共图片地址交付。",
      "required": [
        "assetId",
        "url",
        "width",
        "height",
        "mediaType",
        "altText",
        "aiGenerated",
        "aiDisclosure"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/$defs/PublicImageAsset/properties/assetId"
        },
        "url": {
          "type": "string",
          "pattern": "^/admin/api/v1/image-assets/[A-Za-z0-9._~%-]+/preview$"
        },
        "width": {
          "$ref": "#/$defs/PublicImageAsset/properties/width"
        },
        "height": {
          "$ref": "#/$defs/PublicImageAsset/properties/height"
        },
        "mediaType": {
          "$ref": "#/$defs/PublicImageAsset/properties/mediaType"
        },
        "altText": {
          "$ref": "#/$defs/PublicImageAsset/properties/altText"
        },
        "aiGenerated": {
          "$ref": "#/$defs/PublicImageAsset/properties/aiGenerated"
        },
        "aiDisclosure": {
          "$ref": "#/$defs/PublicImageAsset/properties/aiDisclosure"
        }
      }
    },
    "AdminPreviewLook": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "lookId",
        "formulaId",
        "requiredForPublish",
        "sortOrder",
        "title",
        "scenario",
        "audience",
        "coverImage",
        "detailImages",
        "items",
        "alternatives"
      ],
      "properties": {
        "lookId": {
          "$ref": "#/$defs/PublicLook/properties/lookId"
        },
        "formulaId": {
          "$ref": "#/$defs/PublicLook/properties/formulaId"
        },
        "requiredForPublish": {
          "$ref": "#/$defs/PublicLook/properties/requiredForPublish"
        },
        "sortOrder": {
          "$ref": "#/$defs/PublicLook/properties/sortOrder"
        },
        "title": {
          "$ref": "#/$defs/PublicLook/properties/title"
        },
        "scenario": {
          "$ref": "#/$defs/PublicLook/properties/scenario"
        },
        "audience": {
          "$ref": "#/$defs/PublicLook/properties/audience"
        },
        "coverImage": {
          "$ref": "#/$defs/AdminPreviewImageAsset"
        },
        "detailImages": {
          "type": "array",
          "maxItems": 4,
          "items": {
            "$ref": "#/$defs/AdminPreviewImageAsset"
          }
        },
        "items": {
          "$ref": "#/$defs/PublicLook/properties/items"
        },
        "alternatives": {
          "$ref": "#/$defs/PublicLook/properties/alternatives"
        }
      }
    },
    "AdminUserAction": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "action": {
          "type": "string",
          "enum": [
            "revoke_sessions",
            "suspend",
            "restore",
            "complete_deletion"
          ]
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        }
      },
      "required": [
        "revision",
        "action",
        "reason"
      ]
    },
    "AdminUserDetail": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "profile": {
          "$ref": "#/$defs/UserProfile"
        },
        "favoriteCount": {
          "type": "integer",
          "minimum": 0
        },
        "feedbackCount": {
          "type": "integer",
          "minimum": 0
        },
        "events": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/AdminUserEvent"
          },
          "maxItems": 50
        }
      },
      "required": [
        "profile",
        "favoriteCount",
        "feedbackCount",
        "events"
      ]
    },
    "AdminUserEvent": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "format": "uuid"
        },
        "action": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "actorKind": {
          "type": "string",
          "enum": [
            "user",
            "admin"
          ]
        },
        "reason": {
          "type": "string",
          "minLength": 0,
          "maxLength": 2000
        },
        "occurredAt": {
          "type": "string",
          "format": "date-time"
        }
      },
      "required": [
        "id",
        "action",
        "actorKind",
        "reason",
        "occurredAt"
      ]
    },
    "AdminUserFeedbackUpdate": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "status": {
          "type": "string",
          "enum": [
            "received",
            "in_progress",
            "resolved"
          ]
        },
        "handlingNote": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000
        }
      },
      "required": [
        "revision",
        "status",
        "handlingNote"
      ]
    },
    "AdminUserList": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/AdminUserSummary"
          },
          "maxItems": 20
        },
        "total": {
          "type": "integer",
          "minimum": 0
        },
        "nextOffset": {
          "anyOf": [
            {
              "type": "integer",
              "minimum": 0
            },
            {
              "type": "null"
            }
          ]
        },
        "summary": {
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "totalUsers": {
              "type": "integer",
              "minimum": 0
            },
            "newUsersSevenDays": {
              "type": "integer",
              "minimum": 0
            },
            "loggedInSevenDays": {
              "type": "integer",
              "minimum": 0
            },
            "pendingDeletions": {
              "type": "integer",
              "minimum": 0
            }
          },
          "required": [
            "totalUsers",
            "newUsersSevenDays",
            "loggedInSevenDays",
            "pendingDeletions"
          ]
        }
      },
      "required": [
        "items",
        "total",
        "nextOffset",
        "summary"
      ]
    },
    "AdminUsername": {
      "type": "string",
      "minLength": 3,
      "maxLength": 64,
      "pattern": "^[a-z0-9][a-z0-9._-]{2,63}$",
      "description": "由离线 bootstrap 命令首次创建的唯一小写 ASCII 维护者账号名；限流与校验使用同一规范值。"
    },
    "AdminUsernameInput": {
      "type": "string",
      "minLength": 3,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$",
      "description": "登录输入；服务端在限流与密码校验前执行 NFKC、去除首尾空白并转为规范小写账号名。"
    },
    "AdminUserSummary": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "format": "uuid"
        },
        "nickname": {
          "type": "string",
          "minLength": 0,
          "maxLength": 32
        },
        "preferences": {
          "$ref": "#/$defs/UserPreferences"
        },
        "status": {
          "$ref": "#/$defs/UserAccountStatus"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "lastLoginAt": {
          "type": "string",
          "format": "date-time"
        },
        "deletionRequestedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "favoriteCount": {
          "type": "integer",
          "minimum": 0
        },
        "feedbackCount": {
          "type": "integer",
          "minimum": 0
        }
      },
      "required": [
        "id",
        "nickname",
        "preferences",
        "status",
        "revision",
        "createdAt",
        "lastLoginAt",
        "deletionRequestedAt",
        "favoriteCount",
        "feedbackCount"
      ]
    },
    "AiLabelStatus": {
      "type": "string",
      "enum": [
        "not_applicable",
        "pending",
        "complete",
        "failed"
      ]
    },
    "ApplyDayCorrectionRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "reason"
      ],
      "properties": {
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        }
      }
    },
    "Audience": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "code",
        "label"
      ],
      "properties": {
        "code": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "label": {
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        }
      }
    },
    "AudienceChannelModules": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "audience",
        "copy_and_formula",
        "visual_and_rights"
      ],
      "description": "同一内容版本内的人群频道事实。每个频道独立保存三套以内的方案、配方和图片引用，\n但共享日期、历法、五档、有效期和内容版本。频道代码使用公共 Audience，不使用用户偏好\n的 women/men/all 作为持久化事实。\n",
      "properties": {
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "copy_and_formula": {
          "$ref": "#/$defs/CopyAndFormulaModule"
        },
        "visual_and_rights": {
          "oneOf": [
            {
              "$ref": "#/$defs/VisualAndRightsModule"
            },
            {
              "$ref": "#/$defs/PendingChannelVisualAndRightsModule"
            }
          ]
        }
      }
    },
    "BalanceSuggestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "title",
        "description",
        "preferredTierCode",
        "accessoryExamples"
      ],
      "properties": {
        "title": {
          "type": "string",
          "const": "已经穿了注意色"
        },
        "description": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        },
        "preferredTierCode": {
          "type": "string",
          "const": "da_ji"
        },
        "accessoryExamples": {
          "type": "array",
          "minItems": 1,
          "maxItems": 10,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "enum": [
              "丝巾",
              "围巾",
              "包",
              "鞋",
              "领带",
              "耳饰",
              "手机壳",
              "帽子",
              "腰带",
              "首饰"
            ]
          }
        }
      }
    },
    "Basis": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "steps",
        "disclaimer"
      ],
      "properties": {
        "steps": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "type": "string",
            "maxLength": 300
          }
        },
        "disclaimer": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        }
      }
    },
    "CalendarAlgorithmModule": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "calendar",
        "tiers",
        "calendarDataVersion",
        "calendarRuleVersion",
        "algorithmVersion"
      ],
      "properties": {
        "publicDailyEditorial": {
          "$ref": "#/$defs/PublicDailyEditorial"
        },
        "publicDaily": {
          "$ref": "#/$defs/PublicDailySummary"
        },
        "colorBasis": {
          "$ref": "#/$defs/DayColorBasisDecision"
        },
        "calendar": {
          "$ref": "#/$defs/CalendarInfo"
        },
        "tiers": {
          "type": "array",
          "minItems": 5,
          "maxItems": 5,
          "items": {
            "$ref": "#/$defs/Tier"
          }
        },
        "calendarDataVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "calendarRuleVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "algorithmVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        }
      }
    },
    "CalendarInfo": {
      "type": "object",
      "additionalProperties": false,
      "description": "以内容 fortuneDate 为准的日历展示。ganzhiYear/ganzhiMonth 为服务端派生的只读展示值，\n新服务成对提供；允许旧快照或旧响应省略二者。年以立春日期切换，月以节令日期切换，\n使用固定 lunar-javascript 1.7.7 的日期级口径，不根据请求时辰变化。\n日干支、23:00 命理日和五档算法保持既有规则。\n",
      "dependentRequired": {
        "ganzhiYear": [
          "ganzhiMonth"
        ],
        "ganzhiMonth": [
          "ganzhiYear"
        ]
      },
      "required": [
        "weekdayText",
        "lunarDateText",
        "ganzhiDay",
        "branch",
        "dayElement",
        "dayElementLabel"
      ],
      "properties": {
        "weekdayText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 16
        },
        "lunarDateText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        },
        "ganzhiDay": {
          "type": "string",
          "minLength": 2,
          "maxLength": 8
        },
        "ganzhiYear": {
          "type": "string",
          "readOnly": true,
          "pattern": "^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$",
          "description": "年干支，不带“年”；按所选日期的立春日期边界派生。",
          "example": "丙午"
        },
        "ganzhiMonth": {
          "type": "string",
          "readOnly": true,
          "pattern": "^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$",
          "description": "月干支，不带“月”；按所选日期的节令日期边界派生。",
          "example": "丙申"
        },
        "branch": {
          "type": "string",
          "enum": [
            "子",
            "丑",
            "寅",
            "卯",
            "辰",
            "巳",
            "午",
            "未",
            "申",
            "酉",
            "戌",
            "亥"
          ]
        },
        "dayElement": {
          "$ref": "#/$defs/ElementCode"
        },
        "dayElementLabel": {
          "type": "string",
          "enum": [
            "木",
            "火",
            "土",
            "金",
            "水"
          ]
        }
      }
    },
    "ColorRef": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "colorCode",
        "name"
      ],
      "properties": {
        "colorCode": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        }
      }
    },
    "ContentState": {
      "type": "string",
      "enum": [
        "draft",
        "in_review",
        "changes_requested",
        "approved",
        "scheduled",
        "published",
        "superseded",
        "withdrawn"
      ]
    },
    "ContentVersion": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128,
      "pattern": "^(?!\\s)(?!.*\\s$)[^\\u0000-\\u001F\\u007F]+$",
      "description": "不透明内容版本；禁止首尾空白及 C0/DEL 控制字符，调用方只能比较相等，不得解析。",
      "example": "fd-20260715-r3"
    },
    "ContentVersionSet": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "contentVersion",
        "calendarDataVersion",
        "calendarRuleVersion",
        "algorithmVersion",
        "copyVersion",
        "outfitVersion",
        "assetManifestVersion",
        "posterTemplateVersion"
      ],
      "properties": {
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "calendarDataVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "calendarRuleVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "algorithmVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "copyVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "outfitVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "assetManifestVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "posterTemplateVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        }
      }
    },
    "CopyAndFormulaModule": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "balanceSuggestion",
        "outfitFormulas",
        "basis",
        "share",
        "copyVersion",
        "outfitVersion"
      ],
      "properties": {
        "balanceSuggestion": {
          "$ref": "#/$defs/BalanceSuggestion"
        },
        "outfitFormulas": {
          "type": "array",
          "minItems": 3,
          "items": {
            "$ref": "#/$defs/OutfitFormula"
          }
        },
        "basis": {
          "$ref": "#/$defs/Basis"
        },
        "share": {
          "$ref": "#/$defs/ShareContent"
        },
        "copyVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "outfitVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        }
      }
    },
    "CorrectPublicDailyActivitiesCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "field",
        "values",
        "reason"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "correct_public_daily_activities"
        },
        "field": {
          "type": "string",
          "enum": [
            "almanac.yi",
            "almanac.ji"
          ]
        },
        "values": {
          "$ref": "#/$defs/PublicAlmanacActivities"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        }
      }
    },
    "CorrectPublicDailyDirectionCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "field",
        "value",
        "reason"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "correct_public_daily_direction"
        },
        "field": {
          "type": "string",
          "enum": [
            "almanac.xiDirection",
            "almanac.caiDirection"
          ]
        },
        "value": {
          "$ref": "#/$defs/PublicAlmanacDirection"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        }
      }
    },
    "CorrectPublicDailyNumbersCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "values",
        "reason"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "correct_public_daily_numbers"
        },
        "values": {
          "$ref": "#/$defs/PublicDailyNumberValues"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        }
      }
    },
    "CorrectPublicDailyZodiacsCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "names",
        "reason"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "correct_public_daily_zodiacs"
        },
        "names": {
          "$ref": "#/$defs/PublicDailyZodiacNames"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        }
      }
    },
    "CreateOutfitPlanRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "templateVersion",
        "definition",
        "reason"
      ],
      "properties": {
        "templateVersion": {
          "$ref": "#/$defs/OpaqueId"
        },
        "definition": {
          "$ref": "#/$defs/OutfitPlanDefinition"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        }
      }
    },
    "CreateOutfitTemplateRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "definition",
        "reason"
      ],
      "properties": {
        "definition": {
          "$ref": "#/$defs/OutfitTemplateDefinition"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        }
      }
    },
    "DailyContent": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "effectiveFrom",
        "effectiveTo",
        "calendar",
        "tiers",
        "balanceSuggestion",
        "outfitFormulas",
        "looks",
        "basis",
        "share",
        "versions"
      ],
      "properties": {
        "publicDaily": {
          "description": "公共日运模块；旧快照或数据不完整时显式为 null，客户端不得用原型值补齐。",
          "oneOf": [
            {
              "$ref": "#/$defs/PublicDailySummary"
            },
            {
              "type": "null"
            }
          ]
        },
        "colorBasis": {
          "$ref": "#/$defs/PublicColorBasis"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "audience": {
          "$ref": "#/$defs/UserAudience"
        },
        "effectiveFrom": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "effectiveTo": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "calendar": {
          "$ref": "#/$defs/CalendarInfo"
        },
        "tiers": {
          "type": "array",
          "minItems": 5,
          "maxItems": 5,
          "items": {
            "$ref": "#/$defs/Tier"
          }
        },
        "balanceSuggestion": {
          "$ref": "#/$defs/BalanceSuggestion"
        },
        "outfitFormulas": {
          "type": "array",
          "minItems": 0,
          "items": {
            "$ref": "#/$defs/OutfitFormula"
          }
        },
        "looks": {
          "type": "array",
          "minItems": 0,
          "maxItems": 3,
          "description": "频道投影可为空或包含1至3套；完整频道目标仍为三套，旧兼容投影沿用原槽位语义。",
          "items": {
            "$ref": "#/$defs/PublicLook"
          }
        },
        "basis": {
          "$ref": "#/$defs/Basis"
        },
        "share": {
          "$ref": "#/$defs/ShareContent"
        },
        "versions": {
          "$ref": "#/$defs/ContentVersionSet"
        }
      }
    },
    "DailyContentProduction": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "draftId",
        "draftRevision",
        "status",
        "imageSlots",
        "requiredGenerationComplete",
        "requiredImagesReady",
        "optionalImageStatus",
        "completedImageSlots",
        "pendingImageSlots",
        "lastError",
        "updatedAt"
      ],
      "properties": {
        "imagePreparationMode": {
          "type": "string",
          "enum": [
            "automatic_generation",
            "library_reuse"
          ],
          "description": "图片准备方式；省略兼容历史自动生图。图库模式不创建生图任务，ready 表示所选图库素材已就绪，generation 计数保持零。"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "status": {
          "$ref": "#/$defs/DailyContentProductionStatus"
        },
        "imageSlots": {
          "type": "array",
          "minItems": 3,
          "maxItems": 6,
          "description": "旧状态为无 audience 的三槽数组；频道化状态按 audience 分组，每组固定 required_primary、required_alternative、optional 三槽，最多两组。",
          "items": {
            "oneOf": [
              {
                "$ref": "#/$defs/RequiredPrimaryImageSlotProduction"
              },
              {
                "$ref": "#/$defs/RequiredAlternativeImageSlotProduction"
              },
              {
                "$ref": "#/$defs/OptionalImageSlotProduction"
              }
            ]
          }
        },
        "requiredGenerationComplete": {
          "type": "boolean",
          "description": "表示每个频道的两个必备槽位当前 generation 均已完成；不表示图片已人工检查或已具备公开交付资格，optional 不参与计算。"
        },
        "requiredImagesReady": {
          "type": "boolean",
          "description": "每个频道的两个必备槽位均已有显式选择的候选，可用于冻结发布；人工上传或选择可以在自动 generation 失败后恢复该状态。"
        },
        "optionalImageStatus": {
          "$ref": "#/$defs/DailyImageSlotProductionStatus"
        },
        "completedImageSlots": {
          "type": "integer",
          "minimum": 0,
          "maximum": 4,
          "deprecated": true,
          "description": "所有频道必备槽位当前 generation 中已完成的数量；旧单频道最大为2，optional 单独读取 optionalImageStatus。"
        },
        "pendingImageSlots": {
          "type": "integer",
          "minimum": 0,
          "maximum": 4,
          "deprecated": true,
          "description": "所有频道必备槽位当前 generation 中待处理的数量；旧单频道最大为2，failed 与 optional 均不计入。"
        },
        "lastError": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 500
            },
            {
              "type": "null"
            }
          ]
        },
        "updatedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        }
      }
    },
    "DailyContentProductionStatus": {
      "type": "string",
      "enum": [
        "generating",
        "awaiting_review",
        "failed"
      ]
    },
    "DailyContentResponse": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "requestedFortuneDate",
        "content",
        "resolution"
      ],
      "properties": {
        "requestedFortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "content": {
          "$ref": "#/$defs/DailyContent"
        },
        "resolution": {
          "$ref": "#/$defs/VersionResolution"
        }
      }
    },
    "DailyImageSlot": {
      "type": "string",
      "enum": [
        "required_primary",
        "required_alternative",
        "optional"
      ],
      "description": "每日图片槽位；两个 required 槽位为发布必备，optional 最多一张且不阻塞发布。"
    },
    "DailyImageSlotProductionStatus": {
      "type": "string",
      "enum": [
        "not_requested",
        "pending",
        "ready",
        "failed"
      ]
    },
    "DailyOutfitUse": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "useId",
        "revision",
        "fortuneDate",
        "draftId",
        "imageSlot",
        "planVersion",
        "assetId",
        "profileRevision",
        "contentVersion",
        "origin",
        "status",
        "reason",
        "createdAt",
        "updatedAt",
        "usedAt"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/Audience",
          "description": "频道化使用记录所属人群；旧记录的 legacy 身份省略此字段，不根据资料或图片推测补齐。"
        },
        "publishedAssetIds": {
          "type": "array",
          "maxItems": 6,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/OpaqueId"
          },
          "description": "已知发布事件实际列出的封面及细节素材；assetId 仍指选用原图。未有发布凭据时省略，不代表用户实际浏览或穿着。"
        },
        "useId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "imageSlot": {
          "$ref": "#/$defs/DailyImageSlot"
        },
        "planVersion": {
          "anyOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        },
        "assetId": {
          "anyOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        },
        "profileRevision": {
          "anyOf": [
            {
              "type": "integer",
              "minimum": 1,
              "maximum": 9007199254740991
            },
            {
              "type": "null"
            }
          ]
        },
        "contentVersion": {
          "anyOf": [
            {
              "$ref": "#/$defs/ContentVersion"
            },
            {
              "type": "null"
            }
          ]
        },
        "origin": {
          "$ref": "#/$defs/DailyOutfitUseOrigin"
        },
        "status": {
          "$ref": "#/$defs/DailyOutfitUseStatus"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "updatedAt": {
          "type": "string",
          "format": "date-time"
        },
        "usedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "description": "管理用日期记录，非公开内容状态机。legacy_import 是迁移导入，legacy_content 是运行时旧内容记录；两者不编造方案与分类版本。其余选择必须绑定方案，图库复用必须绑定已确认分类版本。usedAt 仅在已知真实发布时刻时填写，历史资料不足则为 null。",
      "allOf": [
        {
          "if": {
            "properties": {
              "origin": {
                "enum": [
                  "legacy_import",
                  "legacy_content"
                ]
              }
            },
            "required": [
              "origin"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "planVersion": {
                "type": "null"
              },
              "profileRevision": {
                "type": "null"
              },
              "assetId": {
                "type": "string"
              },
              "contentVersion": {
                "type": "string"
              }
            },
            "type": "object",
            "additionalProperties": true
          },
          "else": {
            "properties": {
              "planVersion": {
                "type": "string"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        },
        {
          "if": {
            "properties": {
              "origin": {
                "const": "library"
              }
            },
            "required": [
              "origin"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "assetId": {
                "type": "string"
              },
              "profileRevision": {
                "type": "integer"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        },
        {
          "if": {
            "properties": {
              "status": {
                "const": "published"
              }
            },
            "required": [
              "status"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "assetId": {
                "type": "string"
              },
              "contentVersion": {
                "type": "string"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "DailyOutfitUseOrigin": {
      "type": "string",
      "enum": [
        "library",
        "generated",
        "legacy_import",
        "legacy_content"
      ]
    },
    "DailyOutfitUsePage": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items",
        "nextCursor"
      ],
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/DailyOutfitUse"
          },
          "minItems": 0,
          "maxItems": 50
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "DailyOutfitUseStatus": {
      "type": "string",
      "enum": [
        "reserved",
        "published",
        "released",
        "replacement_required"
      ]
    },
    "DayColorBasisChangeResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "correctionId",
        "draftId",
        "fortuneDate",
        "correctionRevision",
        "draftRevision",
        "decision",
        "invalidatedImageSlots"
      ],
      "properties": {
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "correctionRevision": {
          "$ref": "#/$defs/DayCorrectionRevision"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "decision": {
          "$ref": "#/$defs/DayColorBasisDecision"
        },
        "invalidatedImageSlots": {
          "type": "array",
          "uniqueItems": true,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/DailyImageSlot"
          }
        }
      }
    },
    "DayColorBasisDecision": {
      "type": "object",
      "additionalProperties": false,
      "description": "服务端生成的本日配色决定，属于草稿与不可变版本快照；通用模块编辑不得创建、修改或删除它。",
      "required": [
        "decisionId",
        "fortuneDate",
        "mode",
        "element",
        "originalElement",
        "actorId",
        "reason",
        "changedAt"
      ],
      "properties": {
        "decisionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "mode": {
          "$ref": "#/$defs/DayColorBasisMode"
        },
        "element": {
          "$ref": "#/$defs/ElementCode"
        },
        "originalElement": {
          "$ref": "#/$defs/ElementCode"
        },
        "actorId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        },
        "changedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        }
      }
    },
    "DayColorBasisMode": {
      "type": "string",
      "enum": [
        "automatic",
        "manual"
      ]
    },
    "DayCorrectionApplyMode": {
      "type": "string",
      "enum": [
        "immediate",
        "scheduled"
      ]
    },
    "DayCorrectionApplyResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "correctionId",
        "correctionRevision",
        "draftRevision",
        "mode",
        "action"
      ],
      "properties": {
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "correctionRevision": {
          "$ref": "#/$defs/DayCorrectionRevision"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "mode": {
          "$ref": "#/$defs/DayCorrectionApplyMode"
        },
        "action": {
          "$ref": "#/$defs/LifecycleActionResult"
        }
      }
    },
    "DayCorrectionCommand": {
      "oneOf": [
        {
          "$ref": "#/$defs/SetPublicDailyTextCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyNumbersCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyZodiacsCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyDirectionCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyActivitiesCommand"
        },
        {
          "$ref": "#/$defs/RestorePublicDailyFieldCommand"
        },
        {
          "$ref": "#/$defs/RegeneratePublicDailyCommand"
        },
        {
          "$ref": "#/$defs/SetTierExplanationCommand"
        },
        {
          "$ref": "#/$defs/SetOutfitFormulaDisclaimerCommand"
        },
        {
          "$ref": "#/$defs/SetOutfitFormulaTitleCommand"
        },
        {
          "$ref": "#/$defs/SetBasisDisclaimerCommand"
        },
        {
          "$ref": "#/$defs/SetBalanceSuggestionDescriptionCommand"
        },
        {
          "$ref": "#/$defs/SetShareCopyCommand"
        },
        {
          "$ref": "#/$defs/ReplaceImageCoverCommand"
        }
      ],
      "discriminator": {
        "propertyName": "kind",
        "mapping": {
          "set_public_daily_text": "#/components/schemas/SetPublicDailyTextCommand",
          "correct_public_daily_numbers": "#/components/schemas/CorrectPublicDailyNumbersCommand",
          "correct_public_daily_zodiacs": "#/components/schemas/CorrectPublicDailyZodiacsCommand",
          "correct_public_daily_direction": "#/components/schemas/CorrectPublicDailyDirectionCommand",
          "correct_public_daily_activities": "#/components/schemas/CorrectPublicDailyActivitiesCommand",
          "restore_public_daily_field": "#/components/schemas/RestorePublicDailyFieldCommand",
          "regenerate_public_daily": "#/components/schemas/RegeneratePublicDailyCommand",
          "set_tier_explanation": "#/components/schemas/SetTierExplanationCommand",
          "set_outfit_formula_disclaimer": "#/components/schemas/SetOutfitFormulaDisclaimerCommand",
          "set_outfit_formula_title": "#/components/schemas/SetOutfitFormulaTitleCommand",
          "set_basis_disclaimer": "#/components/schemas/SetBasisDisclaimerCommand",
          "set_balance_suggestion_description": "#/components/schemas/SetBalanceSuggestionDescriptionCommand",
          "set_share_copy": "#/components/schemas/SetShareCopyCommand",
          "replace_image_cover": "#/components/schemas/ReplaceImageCoverCommand"
        }
      }
    },
    "DayCorrectionRevision": {
      "type": "integer",
      "minimum": 1
    },
    "DayCorrectionStatus": {
      "type": "string",
      "enum": [
        "open",
        "applying",
        "submitted",
        "applied",
        "abandoned"
      ]
    },
    "DayCorrectionWorkingCopy": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "correctionId",
        "fortuneDate",
        "draftId",
        "correctionRevision",
        "draftRevision",
        "status",
        "applyMode",
        "sourceContentVersion",
        "baselineActiveContentVersion",
        "submittedContentVersion",
        "createdAt",
        "updatedAt",
        "modules"
      ],
      "properties": {
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "correctionRevision": {
          "$ref": "#/$defs/DayCorrectionRevision"
        },
        "draftRevision": {
          "$ref": "#/$defs/DraftRevision"
        },
        "status": {
          "$ref": "#/$defs/DayCorrectionStatus"
        },
        "applyMode": {
          "oneOf": [
            {
              "$ref": "#/$defs/DayCorrectionApplyMode"
            },
            {
              "type": "null"
            }
          ]
        },
        "sourceContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "baselineActiveContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "submittedContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "createdAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "updatedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "modules": {
          "$ref": "#/$defs/DraftModules"
        },
        "preview": {
          "$ref": "#/$defs/AdminDraftPreview"
        }
      }
    },
    "DayOutfitSelection": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "correctionId",
        "draftId",
        "fortuneDate",
        "imageSlot",
        "currentUse",
        "candidates",
        "nextCursor"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/ProductionChannelAudience",
          "description": "本次候选及当前选用所属的明确频道；legacy 响应省略。"
        },
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "imageSlot": {
          "$ref": "#/$defs/DailyImageSlot"
        },
        "currentUse": {
          "anyOf": [
            {
              "$ref": "#/$defs/DailyOutfitUse"
            },
            {
              "type": "null"
            }
          ]
        },
        "candidates": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitSelectionCandidate"
          },
          "minItems": 0,
          "maxItems": 50
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "DayOutfitSelectionResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "correctionId",
        "draftId",
        "correctionRevision",
        "draftRevision",
        "use",
        "generationJobId"
      ],
      "properties": {
        "correctionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "draftId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "correctionRevision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "draftRevision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "use": {
          "$ref": "#/$defs/DailyOutfitUse"
        },
        "generationJobId": {
          "anyOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "generationJobId": {
                "type": "string"
              }
            },
            "required": [
              "generationJobId"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "use": {
                "properties": {
                  "origin": {
                    "const": "generated"
                  },
                  "status": {
                    "const": "reserved"
                  },
                  "assetId": {
                    "type": "null"
                  },
                  "profileRevision": {
                    "type": "null"
                  }
                },
                "type": "object",
                "additionalProperties": true
              }
            },
            "type": "object",
            "additionalProperties": true
          },
          "else": {
            "properties": {
              "use": {
                "properties": {
                  "assetId": {
                    "type": "string"
                  }
                },
                "type": "object",
                "additionalProperties": true
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "DraftModules": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "calendar_algorithm",
        "copy_and_formula",
        "visual_and_rights",
        "poster_consistency"
      ],
      "properties": {
        "calendar_algorithm": {
          "oneOf": [
            {
              "$ref": "#/$defs/CalendarAlgorithmModule"
            },
            {
              "type": "null"
            }
          ]
        },
        "copy_and_formula": {
          "oneOf": [
            {
              "$ref": "#/$defs/CopyAndFormulaModule"
            },
            {
              "type": "null"
            }
          ]
        },
        "visual_and_rights": {
          "oneOf": [
            {
              "$ref": "#/$defs/VisualAndRightsModule"
            },
            {
              "type": "null"
            }
          ]
        },
        "poster_consistency": {
          "oneOf": [
            {
              "$ref": "#/$defs/PosterConsistencyModule"
            },
            {
              "type": "null"
            }
          ]
        },
        "audience_channels": {
          "type": "array",
          "minItems": 1,
          "maxItems": 4,
          "description": "男女频道及兼容中性频道的独立内容模块；旧快照省略此字段时按原单频道读取。",
          "items": {
            "$ref": "#/$defs/AudienceChannelModules"
          }
        }
      }
    },
    "DraftRevision": {
      "type": "integer",
      "minimum": 1
    },
    "ElementCode": {
      "type": "string",
      "enum": [
        "wood",
        "fire",
        "earth",
        "metal",
        "water"
      ]
    },
    "EvidenceReference": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "reference"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "attachment",
            "message_link",
            "document",
            "note"
          ]
        },
        "reference": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        }
      }
    },
    "FortuneDate": {
      "type": "string",
      "format": "date",
      "description": "Five 命理日；北京时间 23:00 进入下一命理日。",
      "example": "2026-07-15"
    },
    "FreezeOutfitTemplateRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "enabled",
        "reason"
      ],
      "properties": {
        "enabled": {
          "type": "boolean"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        }
      }
    },
    "GarmentItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "category",
        "categoryLabel",
        "colorCode",
        "description"
      ],
      "properties": {
        "category": {
          "type": "string",
          "enum": [
            "top",
            "bottom",
            "dress",
            "outerwear",
            "shoes",
            "bag",
            "accessory"
          ]
        },
        "categoryLabel": {
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        },
        "colorCode": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "description": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        }
      }
    },
    "GenerateDailyContentRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate"
      ],
      "properties": {
        "audiences": {
          "type": "array",
          "minItems": 1,
          "maxItems": 2,
          "uniqueItems": true,
          "description": "仅为管理员明确选择的频道准备任务；同一 code 不得重复。省略时保留旧单频道行为，不自动启用双频道。",
          "items": {
            "$ref": "#/$defs/ProductionChannelAudience"
          }
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        }
      }
    },
    "ImageAssetUploadMetadata": {
      "type": "object",
      "additionalProperties": false,
      "allOf": [
        {
          "$ref": "#/$defs/ImageSourceAndGenerationMetadata"
        }
      ],
      "required": [
        "altText",
        "sourceType",
        "generationMethod",
        "declaredModel",
        "promptVersion",
        "generatedAt",
        "reproductionReference",
        "sourceMaterialReferences",
        "rightsRecordIds",
        "aiLabelStatus"
      ],
      "properties": {
        "altText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": "\\S"
        },
        "sourceType": {
          "type": "string",
          "enum": [
            "licensed",
            "ai_generated",
            "fallback_template"
          ]
        },
        "generationMethod": {
          "$ref": "#/$defs/ImageGenerationMethod"
        },
        "declaredModel": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "promptVersion": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "generatedAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "reproductionReference": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 500,
              "pattern": "\\S"
            },
            {
              "type": "null"
            }
          ]
        },
        "sourceMaterialReferences": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500,
            "pattern": "\\S"
          }
        },
        "rightsRecordIds": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/OpaqueId"
          }
        },
        "aiLabelStatus": {
          "$ref": "#/$defs/AiLabelStatus"
        }
      },
      "description": "AI 素材必须提供声明模型、提示词版本、生成时间和重现引用；非 AI 素材的这些字段可以为空。\n"
    },
    "ImageGenerationMethod": {
      "type": "string",
      "description": "供应商无关的图片生成或上传方式，不保存具体中转品牌。",
      "enum": [
        "codex",
        "relay",
        "external_tool",
        "licensed_upload",
        "owned_upload",
        "fallback_template"
      ]
    },
    "ImageManualCheckStatus": {
      "type": "string",
      "enum": [
        "passed",
        "failed"
      ]
    },
    "ImageManualReview": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "reviewId",
        "reviewerAccountId",
        "reviewedAt",
        "notes",
        "colorAndCopyConsistency",
        "garmentAndPersonIntegrity",
        "rightsAndIdentityRisk",
        "scenarioAndImitability",
        "mobileAndWechatPreview",
        "aiLabelCompliance"
      ],
      "properties": {
        "reviewId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "reviewerAccountId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "reviewedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "notes": {
          "type": "string",
          "maxLength": 2000
        },
        "colorAndCopyConsistency": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        },
        "garmentAndPersonIntegrity": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        },
        "rightsAndIdentityRisk": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        },
        "scenarioAndImitability": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        },
        "mobileAndWechatPreview": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        },
        "aiLabelCompliance": {
          "$ref": "#/$defs/ImageManualCheckStatus"
        }
      }
    },
    "ImageReviewStatus": {
      "type": "string",
      "enum": [
        "pending",
        "approved",
        "rejected",
        "withdrawn"
      ]
    },
    "ImageRightsStatus": {
      "type": "string",
      "enum": [
        "pending",
        "cleared",
        "rejected",
        "revoked"
      ]
    },
    "ImageSourceAndGenerationMetadata": {
      "description": "来源类型与生成方式必须配对：AI 素材只使用 codex、relay 或 external_tool，并提供完整生成追溯；\n授权或自有上传只使用 licensed_upload 或 owned_upload；审核降级模板只使用 fallback_template。\n",
      "oneOf": [
        {
          "type": "object",
          "required": [
            "sourceType",
            "generationMethod",
            "declaredModel",
            "promptVersion",
            "generatedAt",
            "reproductionReference"
          ],
          "properties": {
            "sourceType": {
              "type": "string",
              "const": "ai_generated"
            },
            "generationMethod": {
              "type": "string",
              "enum": [
                "codex",
                "relay",
                "external_tool"
              ]
            },
            "declaredModel": {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            "promptVersion": {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            "generatedAt": {
              "$ref": "#/$defs/ZonedDateTime"
            },
            "reproductionReference": {
              "type": "string",
              "minLength": 1,
              "maxLength": 500,
              "pattern": "\\S"
            }
          }
        },
        {
          "type": "object",
          "required": [
            "sourceType",
            "generationMethod"
          ],
          "properties": {
            "sourceType": {
              "type": "string",
              "const": "licensed"
            },
            "generationMethod": {
              "type": "string",
              "enum": [
                "licensed_upload",
                "owned_upload"
              ]
            }
          }
        },
        {
          "type": "object",
          "required": [
            "sourceType",
            "generationMethod"
          ],
          "properties": {
            "sourceType": {
              "type": "string",
              "const": "fallback_template"
            },
            "generationMethod": {
              "type": "string",
              "const": "fallback_template"
            }
          }
        }
      ]
    },
    "LifecycleActionResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "contentVersion",
        "state",
        "lifecycleRevision",
        "activeContentVersion",
        "transitions",
        "auditEventId"
      ],
      "properties": {
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "state": {
          "$ref": "#/$defs/ContentState"
        },
        "lifecycleRevision": {
          "$ref": "#/$defs/LifecycleRevision"
        },
        "activeContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "transitions": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/StateTransition"
          }
        },
        "auditEventId": {
          "$ref": "#/$defs/OpaqueId"
        }
      }
    },
    "LifecycleRevision": {
      "type": "integer",
      "minimum": 1
    },
    "LookAlternative": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "replaceCategory",
        "description"
      ],
      "properties": {
        "replaceCategory": {
          "type": "string",
          "maxLength": 64
        },
        "description": {
          "type": "string",
          "maxLength": 200
        }
      }
    },
    "LookDraft": {
      "type": "object",
      "additionalProperties": false,
      "allOf": [
        {
          "oneOf": [
            {
              "type": "object",
              "required": [
                "imageSlot",
                "requiredForPublish",
                "fallbackAssetId"
              ],
              "properties": {
                "imageSlot": {
                  "type": "string",
                  "enum": [
                    "required_primary",
                    "required_alternative"
                  ]
                },
                "requiredForPublish": {
                  "type": "boolean",
                  "const": true
                },
                "fallbackAssetId": {
                  "$ref": "#/$defs/OpaqueId"
                }
              }
            },
            {
              "type": "object",
              "required": [
                "imageSlot",
                "requiredForPublish",
                "fallbackAssetId"
              ],
              "properties": {
                "imageSlot": {
                  "type": "string",
                  "const": "optional"
                },
                "requiredForPublish": {
                  "type": "boolean",
                  "const": false
                },
                "fallbackAssetId": {
                  "oneOf": [
                    {
                      "$ref": "#/$defs/OpaqueId"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              }
            }
          ]
        }
      ],
      "required": [
        "lookId",
        "formulaId",
        "imageSlot",
        "requiredForPublish",
        "sortOrder",
        "title",
        "scenario",
        "audience",
        "coverAssetId",
        "detailAssetIds",
        "fallbackAssetId",
        "items",
        "alternatives"
      ],
      "properties": {
        "lookId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "formulaId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "imageSlot": {
          "$ref": "#/$defs/DailyImageSlot",
          "description": "每日 2+1 只统计封面槽位；细节图和降级素材不计入。"
        },
        "requiredForPublish": {
          "type": "boolean",
          "description": "兼容字段；两个 required 槽位必须为 true，optional 必须为 false。"
        },
        "sortOrder": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "coverAssetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "detailAssetIds": {
          "type": "array",
          "maxItems": 4,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/OpaqueId"
          }
        },
        "fallbackAssetId": {
          "oneOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ],
          "description": "同一快照内已经审核通过的降级素材。两个必备槽位必须提供与 coverAssetId 不同、存在于 assets、\n权利和 AI 标识就绪的素材；optional 槽位允许为空，非空时仍需满足相同安全条件。\n"
        },
        "items": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/GarmentItem"
          }
        },
        "alternatives": {
          "type": "array",
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/LookAlternative"
          }
        }
      }
    },
    "MasterReviewEvidence": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "evidenceId",
        "reviewerDisplayName",
        "reviewedAt",
        "conclusion",
        "notes",
        "references"
      ],
      "properties": {
        "evidenceId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "reviewerDisplayName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "reviewedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "conclusion": {
          "type": "string",
          "enum": [
            "confirmed",
            "changes_requested"
          ]
        },
        "notes": {
          "type": "string",
          "maxLength": 2000
        },
        "references": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "items": {
            "$ref": "#/$defs/EvidenceReference"
          }
        }
      }
    },
    "NullableContentVersion": {
      "oneOf": [
        {
          "$ref": "#/$defs/ContentVersion"
        },
        {
          "type": "null"
        }
      ]
    },
    "OpaqueId": {
      "type": "string",
      "minLength": 1,
      "maxLength": 128,
      "description": "不透明标识；调用方不得解析。"
    },
    "OpenDayCorrectionRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate"
      ],
      "properties": {
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        }
      }
    },
    "OptionalImageSlotProduction": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "imageSlot",
        "status",
        "deliveryReady",
        "attempts",
        "attemptLimit",
        "lastError",
        "nextAttemptAt",
        "canRetry"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/Audience",
          "description": "频道化生产槽位所属人群；旧单频道生产状态可省略。"
        },
        "imageSlot": {
          "type": "string",
          "const": "optional"
        },
        "status": {
          "$ref": "#/$defs/DailyImageSlotProductionStatus"
        },
        "deliveryReady": {
          "type": "boolean",
          "description": "该可选槽位已有显式选择的候选；optional 无论取值都不阻塞发布。"
        },
        "attempts": {
          "type": "integer",
          "minimum": 0
        },
        "attemptLimit": {
          "type": "integer",
          "minimum": 0
        },
        "lastError": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 2000
            },
            {
              "type": "null"
            }
          ]
        },
        "nextAttemptAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "canRetry": {
          "type": "boolean"
        }
      }
    },
    "OptionalImageStatus": {
      "type": "string",
      "enum": [
        "not_requested",
        "pending",
        "ready",
        "failed",
        "omitted"
      ],
      "description": "第三套状态不阻止已有安全内容展示，但未齐三套进入运营待办。"
    },
    "OutfitColorRole": {
      "type": "string",
      "enum": [
        "primary",
        "secondary",
        "accent"
      ]
    },
    "OutfitEligibilityReason": {
      "type": "string",
      "enum": [
        "template_disabled",
        "template_version_changed",
        "month_mismatch",
        "scenario_mismatch",
        "audience_mismatch",
        "weight_mismatch",
        "same_day_duplicate",
        "color_mismatch",
        "garment_mismatch",
        "classification_pending",
        "review_incomplete",
        "rights_incomplete",
        "ai_label_incomplete",
        "asset_withdrawn",
        "asset_unavailable",
        "reuse_disabled",
        "composition_mismatch",
        "recently_used",
        "future_reserved",
        "generation_unconfigured",
        "generation_result_unknown",
        "no_eligible_plan"
      ]
    },
    "OutfitFavorite": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "lookId",
        "contentVersion",
        "savedAt",
        "preview"
      ],
      "properties": {
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "lookId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "savedAt": {
          "type": "string",
          "format": "date-time"
        },
        "audience": {
          "$ref": "#/$defs/UserAudience",
          "description": "由当前同日同版本的安全公开投影唯一定位该收藏后返回的查看频道，不根据用户偏好猜测，不写入收藏记录。仅在预览可安全交付且能确定频道时返回；旧响应可以省略。小程序重开详情及后续分享须保留此值。无法唯一定位、版本替换或内容不可用时不返回频道，preview为null。"
        },
        "preview": {
          "anyOf": [
            {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "title",
                "imageUrl",
                "aiLabel"
              ],
              "properties": {
                "title": {
                  "type": "string",
                  "maxLength": 80
                },
                "imageUrl": {
                  "type": "string",
                  "maxLength": 2048
                },
                "aiLabel": {
                  "type": "string",
                  "maxLength": 100
                }
              }
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "OutfitFavoriteList": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items",
        "total",
        "nextOffset"
      ],
      "properties": {
        "items": {
          "type": "array",
          "maxItems": 20,
          "items": {
            "$ref": "#/$defs/OutfitFavorite"
          }
        },
        "total": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100
        },
        "nextOffset": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 0,
          "maximum": 100
        }
      }
    },
    "OutfitFavoriteState": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "saved",
        "contentVersion"
      ],
      "properties": {
        "saved": {
          "type": "boolean"
        },
        "contentVersion": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 128
        }
      }
    },
    "OutfitFormula": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "formulaId",
        "kind",
        "title",
        "scenario",
        "audience",
        "slots",
        "lookIds",
        "disclaimer"
      ],
      "properties": {
        "formulaId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "kind": {
          "type": "string",
          "enum": [
            "mono",
            "dual",
            "triple"
          ]
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "slots": {
          "type": "array",
          "minItems": 1,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/OutfitSlot"
          }
        },
        "lookIds": {
          "type": "array",
          "maxItems": 3,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/OpaqueId"
          }
        },
        "disclaimer": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        }
      }
    },
    "OutfitGarmentCategory": {
      "type": "string",
      "enum": [
        "top",
        "bottom",
        "dress",
        "outerwear",
        "shoes",
        "bag",
        "accessory"
      ]
    },
    "OutfitImageChecks": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "colorAndCopyConsistency",
        "garmentAndPersonIntegrity",
        "rightsAndIdentityRisk",
        "scenarioAndImitability",
        "mobileAndWechatPreview",
        "aiLabelCompliance"
      ],
      "properties": {
        "colorAndCopyConsistency": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        },
        "garmentAndPersonIntegrity": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        },
        "rightsAndIdentityRisk": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        },
        "scenarioAndImitability": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        },
        "mobileAndWechatPreview": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        },
        "aiLabelCompliance": {
          "$ref": "#/$defs/OutfitImageCheckStatus"
        }
      }
    },
    "OutfitImageCheckStatus": {
      "type": "string",
      "enum": [
        "pending",
        "passed",
        "failed"
      ]
    },
    "OutfitImageInspection": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "inspectionId",
        "assetId",
        "revision",
        "actorId",
        "recordedAt",
        "reviewStatus",
        "review",
        "rightsRecords"
      ],
      "properties": {
        "inspectionId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "actorId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "recordedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "reviewStatus": {
          "type": "string",
          "enum": [
            "pending",
            "approved",
            "rejected"
          ]
        },
        "review": {
          "$ref": "#/$defs/OutfitImageInspectionRequest"
        },
        "rightsRecords": {
          "type": "array",
          "maxItems": 20,
          "items": {
            "$ref": "#/$defs/RightsRecord"
          }
        }
      }
    },
    "OutfitImageInspectionHistory": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetId",
        "revision",
        "source",
        "latest",
        "items",
        "nextCursor"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "revision": {
          "$ref": "#/$defs/OutfitLibraryRevision"
        },
        "source": {
          "$ref": "#/$defs/AdminImageAsset"
        },
        "latest": {
          "anyOf": [
            {
              "$ref": "#/$defs/OutfitImageInspection"
            },
            {
              "type": "null"
            }
          ]
        },
        "items": {
          "type": "array",
          "maxItems": 50,
          "items": {
            "$ref": "#/$defs/OutfitImageInspection"
          }
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 32
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "OutfitImageInspectionRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "checks",
        "rightsStatus",
        "aiLabelStatus",
        "rightsEvidence",
        "notes"
      ],
      "properties": {
        "checks": {
          "$ref": "#/$defs/OutfitImageChecks"
        },
        "rightsStatus": {
          "$ref": "#/$defs/ImageRightsStatus"
        },
        "aiLabelStatus": {
          "$ref": "#/$defs/AiLabelStatus"
        },
        "rightsEvidence": {
          "type": "array",
          "maxItems": 20,
          "items": {
            "$ref": "#/$defs/OutfitImageRightsEvidence"
          }
        },
        "notes": {
          "type": "string",
          "maxLength": 2000
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "rightsStatus": {
                "const": "cleared"
              }
            }
          },
          "then": {
            "properties": {
              "rightsEvidence": {
                "minItems": 1
              }
            }
          }
        }
      ]
    },
    "OutfitImageProfile": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetId",
        "revision",
        "previewUrl",
        "profile",
        "reuseEligibility",
        "lastUsedDate",
        "reservedDates"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "revision": {
          "$ref": "#/$defs/OutfitLibraryRevision"
        },
        "previewUrl": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2048,
          "pattern": ".*\\S.*"
        },
        "profile": {
          "anyOf": [
            {
              "$ref": "#/$defs/OutfitImageProfileVersion"
            },
            {
              "type": "null"
            }
          ]
        },
        "reuseEligibility": {
          "$ref": "#/$defs/OutfitReuseEligibility"
        },
        "lastUsedDate": {
          "anyOf": [
            {
              "$ref": "#/$defs/FortuneDate"
            },
            {
              "type": "null"
            }
          ]
        },
        "reservedDates": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/FortuneDate"
          },
          "minItems": 0,
          "maxItems": 62,
          "uniqueItems": true
        }
      },
      "description": "assetId 始终指向既有不可变素材。无分类时 revision=0、profile=null、eligible=false；读取也返回 ETag，首次保存仍需 If-Match。暂停复用仅控制新选择；安全停用继续使用既有素材下线接口。",
      "allOf": [
        {
          "if": {
            "properties": {
              "revision": {
                "const": 0
              }
            },
            "required": [
              "revision"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "profile": {
                "type": "null"
              },
              "reuseEligibility": {
                "properties": {
                  "eligible": {
                    "const": false
                  }
                },
                "type": "object",
                "additionalProperties": true
              }
            },
            "type": "object",
            "additionalProperties": true
          },
          "else": {
            "properties": {
              "profile": {
                "type": "object"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "OutfitImageProfileDefinition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "planVersions",
        "parts",
        "scenario",
        "applicableMonths",
        "weight",
        "composition",
        "imageGroupId",
        "note"
      ],
      "properties": {
        "planVersions": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OpaqueId"
          },
          "minItems": 0,
          "maxItems": 20,
          "uniqueItems": true
        },
        "parts": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitPlanPart"
          },
          "minItems": 1,
          "maxItems": 12
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "applicableMonths": {
          "type": "array",
          "items": {
            "type": "integer",
            "minimum": 1,
            "maximum": 12
          },
          "minItems": 1,
          "maxItems": 12,
          "uniqueItems": true
        },
        "weight": {
          "$ref": "#/$defs/OutfitWeight"
        },
        "composition": {
          "type": "string",
          "enum": [
            "full_body",
            "detail",
            "outfit_board"
          ]
        },
        "imageGroupId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "note": {
          "type": "string",
          "maxLength": 1000
        }
      }
    },
    "OutfitImageProfilePage": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items",
        "nextCursor"
      ],
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitImageProfile"
          },
          "minItems": 0,
          "maxItems": 50
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "OutfitImageProfileVersion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "revision",
        "definition",
        "confirmed",
        "reuseEnabled",
        "createdAt"
      ],
      "properties": {
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "definition": {
          "$ref": "#/$defs/OutfitImageProfileDefinition"
        },
        "confirmed": {
          "type": "boolean"
        },
        "reuseEnabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        }
      }
    },
    "OutfitImageRightsEvidence": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "reference"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "license",
            "terms_snapshot",
            "purchase_receipt",
            "consent",
            "internal_record"
          ]
        },
        "reference": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      }
    },
    "OutfitImageUploadMultipartRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "file",
        "metadata"
      ],
      "properties": {
        "file": {
          "type": "string",
          "format": "binary"
        },
        "metadata": {
          "$ref": "#/$defs/ImageAssetUploadMetadata",
          "description": "UTF-8 JSON普通表单字段；保留来源及生成信息，上传不代表检查通过。"
        }
      }
    },
    "OutfitImageUploadResult": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "asset",
        "previewUrl",
        "reused"
      ],
      "properties": {
        "asset": {
          "$ref": "#/$defs/AdminImageAsset"
        },
        "previewUrl": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2048
        },
        "reused": {
          "type": "boolean",
          "description": "是否定位了此前的同文件素材；幂等重试返回原回执，不更改此值。"
        }
      }
    },
    "OutfitLibraryCode": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[a-z][a-z0-9_:-]*$"
    },
    "OutfitLibraryRevision": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "OutfitPlan": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "planVersion",
        "templateVersion",
        "definition",
        "signature",
        "createdAt"
      ],
      "properties": {
        "planVersion": {
          "$ref": "#/$defs/OpaqueId"
        },
        "templateVersion": {
          "$ref": "#/$defs/OpaqueId"
        },
        "definition": {
          "$ref": "#/$defs/OutfitPlanDefinition"
        },
        "signature": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$"
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        }
      },
      "description": "不可变具体方案。signature 由服务端规范化单品结构、穿法与实际颜色位置计算；不含日期、标题、模特和背景。创建时校验模板版本、partId 唯一性和唯一配色表；实际日槽位适用性在选择时重新验证。"
    },
    "OutfitPlanColor": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "colorCode",
        "role"
      ],
      "properties": {
        "colorCode": {
          "$ref": "#/$defs/OutfitLibraryCode"
        },
        "role": {
          "$ref": "#/$defs/OutfitColorRole"
        }
      }
    },
    "OutfitPlanDefinition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name",
        "familyId",
        "scenario",
        "audience",
        "themeCodes",
        "applicableMonths",
        "weight",
        "purpose",
        "tip",
        "alternatives",
        "formulaKind",
        "parts"
      ],
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": ".*\\S.*"
        },
        "familyId": {
          "$ref": "#/$defs/OutfitLibraryCode"
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "themeCodes": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitLibraryCode"
          },
          "minItems": 0,
          "maxItems": 8,
          "uniqueItems": true
        },
        "applicableMonths": {
          "type": "array",
          "items": {
            "type": "integer",
            "minimum": 1,
            "maximum": 12
          },
          "minItems": 1,
          "maxItems": 12,
          "uniqueItems": true
        },
        "weight": {
          "$ref": "#/$defs/OutfitWeight"
        },
        "purpose": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": ".*\\S.*"
        },
        "tip": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        },
        "alternatives": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/LookAlternative"
          },
          "minItems": 0,
          "maxItems": 12
        },
        "formulaKind": {
          "type": "string",
          "enum": [
            "mono",
            "dual",
            "triple"
          ]
        },
        "parts": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitPlanPart"
          },
          "minItems": 1,
          "maxItems": 12
        }
      }
    },
    "OutfitPlanPage": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items",
        "nextCursor"
      ],
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitPlan"
          },
          "minItems": 0,
          "maxItems": 50
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "OutfitPlanPart": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "partId",
        "category",
        "layer",
        "itemName",
        "silhouette",
        "material",
        "length",
        "wearingMethod",
        "colors"
      ],
      "properties": {
        "partId": {
          "$ref": "#/$defs/OutfitLibraryCode"
        },
        "category": {
          "$ref": "#/$defs/OutfitGarmentCategory"
        },
        "layer": {
          "type": "string",
          "enum": [
            "base",
            "outer",
            "standalone",
            "accessory"
          ]
        },
        "itemName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 60,
          "pattern": ".*\\S.*"
        },
        "silhouette": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": ".*\\S.*"
        },
        "material": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": ".*\\S.*"
        },
        "length": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": ".*\\S.*"
        },
        "wearingMethod": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": ".*\\S.*"
        },
        "colors": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitPlanColor"
          },
          "minItems": 1,
          "maxItems": 4,
          "uniqueItems": true
        }
      }
    },
    "OutfitReuseEligibility": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "eligible",
        "reasons"
      ],
      "properties": {
        "eligible": {
          "type": "boolean"
        },
        "reasons": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitEligibilityReason"
          },
          "minItems": 0,
          "maxItems": 20,
          "uniqueItems": true
        }
      }
    },
    "OutfitSelectionCandidate": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "plan",
        "assetId",
        "previewUrl",
        "requiresGeneration",
        "hardEligible",
        "reasons"
      ],
      "properties": {
        "canSavePendingInspection": {
          "type": "boolean",
          "deprecated": true,
          "description": "兼容旧草稿接口。Issue"
        },
        "imageOrigin": {
          "type": [
            "string",
            "null"
          ],
          "enum": [
            "library",
            "current_generation",
            null
          ],
          "description": "library 为图库已有图片；current_generation 为当前工作副本拥有的本次生成候选，按首次发布规则判断。是否可选仍以 hardEligible 和 reasons 为准，本次生成不因此获得长期复用资格；待生成时为空。"
        },
        "plan": {
          "$ref": "#/$defs/OutfitPlan"
        },
        "assetId": {
          "anyOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        },
        "previewUrl": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 2048,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        },
        "requiresGeneration": {
          "type": "boolean"
        },
        "hardEligible": {
          "type": "boolean"
        },
        "reasons": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitEligibilityReason"
          },
          "minItems": 0,
          "maxItems": 20,
          "uniqueItems": true
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "requiresGeneration": {
                "const": true
              }
            },
            "required": [
              "requiresGeneration"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "assetId": {
                "type": "null"
              },
              "previewUrl": {
                "type": "null"
              }
            },
            "type": "object",
            "additionalProperties": true
          },
          "else": {
            "properties": {
              "assetId": {
                "type": "string"
              },
              "previewUrl": {
                "type": "string"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "OutfitSlot": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "role",
        "roleLabel",
        "tierCode",
        "colorCodes",
        "ratioPercent",
        "garmentParts"
      ],
      "properties": {
        "role": {
          "type": "string",
          "enum": [
            "primary",
            "secondary",
            "accent"
          ]
        },
        "roleLabel": {
          "type": "string",
          "enum": [
            "主色",
            "辅助色",
            "点缀色"
          ]
        },
        "tierCode": {
          "$ref": "#/$defs/TierCode"
        },
        "colorCodes": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "maxLength": 64
          }
        },
        "ratioPercent": {
          "oneOf": [
            {
              "type": "integer",
              "minimum": 1,
              "maximum": 100
            },
            {
              "type": "null"
            }
          ]
        },
        "garmentParts": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "type": "string",
            "maxLength": 32
          }
        }
      }
    },
    "OutfitTemplate": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "templateId",
        "revision",
        "workingDefinition",
        "selectedVersion",
        "enabled",
        "createdAt",
        "updatedAt"
      ],
      "properties": {
        "templateId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991
        },
        "workingDefinition": {
          "$ref": "#/$defs/OutfitTemplateDefinition"
        },
        "selectedVersion": {
          "anyOf": [
            {
              "$ref": "#/$defs/OutfitTemplateVersion"
            },
            {
              "type": "null"
            }
          ]
        },
        "enabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "updatedAt": {
          "type": "string",
          "format": "date-time"
        }
      }
    },
    "OutfitTemplateDefinition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name",
        "familyId",
        "scenario",
        "audience",
        "themeCodes",
        "applicableMonths",
        "weight",
        "purpose",
        "tip",
        "alternatives",
        "formulaKinds",
        "parts"
      ],
      "properties": {
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": ".*\\S.*"
        },
        "familyId": {
          "$ref": "#/$defs/OutfitLibraryCode"
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "themeCodes": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitLibraryCode"
          },
          "minItems": 0,
          "maxItems": 8,
          "uniqueItems": true
        },
        "applicableMonths": {
          "type": "array",
          "items": {
            "type": "integer",
            "minimum": 1,
            "maximum": 12
          },
          "minItems": 1,
          "maxItems": 12,
          "uniqueItems": true
        },
        "weight": {
          "$ref": "#/$defs/OutfitWeight"
        },
        "purpose": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": ".*\\S.*"
        },
        "tip": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        },
        "alternatives": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/LookAlternative"
          },
          "minItems": 0,
          "maxItems": 12
        },
        "formulaKinds": {
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "mono",
              "dual",
              "triple"
            ]
          },
          "minItems": 1,
          "maxItems": 3,
          "uniqueItems": true
        },
        "parts": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitTemplatePart"
          },
          "minItems": 1,
          "maxItems": 12
        }
      }
    },
    "OutfitTemplatePage": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "items",
        "nextCursor"
      ],
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/OutfitTemplate"
          },
          "minItems": 0,
          "maxItems": 50
        },
        "nextCursor": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256,
              "pattern": ".*\\S.*"
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "OutfitTemplatePart": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "partId",
        "category",
        "layer",
        "itemName",
        "silhouette",
        "material",
        "length",
        "wearingMethod",
        "colorRole"
      ],
      "properties": {
        "partId": {
          "$ref": "#/$defs/OutfitLibraryCode"
        },
        "category": {
          "$ref": "#/$defs/OutfitGarmentCategory"
        },
        "layer": {
          "type": "string",
          "enum": [
            "base",
            "outer",
            "standalone",
            "accessory"
          ]
        },
        "itemName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 60,
          "pattern": ".*\\S.*"
        },
        "silhouette": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": ".*\\S.*"
        },
        "material": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120,
          "pattern": ".*\\S.*"
        },
        "length": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": ".*\\S.*"
        },
        "wearingMethod": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "pattern": ".*\\S.*"
        },
        "colorRole": {
          "$ref": "#/$defs/OutfitColorRole"
        }
      }
    },
    "OutfitTemplateVersion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "templateVersion",
        "templateId",
        "definition",
        "createdAt"
      ],
      "properties": {
        "templateVersion": {
          "$ref": "#/$defs/OpaqueId"
        },
        "templateId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "definition": {
          "$ref": "#/$defs/OutfitTemplateDefinition"
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        }
      }
    },
    "OutfitWeight": {
      "type": "string",
      "enum": [
        "light",
        "medium",
        "warm"
      ]
    },
    "PendingChannelVisualAndRightsModule": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetManifestVersion",
        "assets",
        "looks",
        "rightsRecords"
      ],
      "description": "仅用于等待图片候选的频道草稿空壳，不声明已有图片。三个数组必须全空；冻结须先由已选择候选补齐，发布前检查不允许该空壳通过。完整 VisualAndRightsModule 的门槛保持不变。",
      "properties": {
        "assetManifestVersion": {
          "type": "string",
          "const": "pending-channel-selection-v1"
        },
        "assets": {
          "type": "array",
          "maxItems": 0,
          "items": {
            "$ref": "#/$defs/AdminImageAsset"
          }
        },
        "looks": {
          "type": "array",
          "maxItems": 0,
          "items": {
            "$ref": "#/$defs/LookDraft"
          }
        },
        "rightsRecords": {
          "type": "array",
          "maxItems": 0,
          "items": {
            "$ref": "#/$defs/RightsRecord"
          }
        }
      }
    },
    "PosterConsistencyModule": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "posterTemplateVersion",
        "templateId",
        "sampleAssetId"
      ],
      "properties": {
        "posterTemplateVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "templateId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "sampleAssetId": {
          "$ref": "#/$defs/OpaqueId"
        }
      }
    },
    "PreflightCheck": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "code",
        "status",
        "message"
      ],
      "properties": {
        "code": {
          "type": "string",
          "enum": [
            "calendar_algorithm",
            "calendar_golden_data",
            "master_review_evidence",
            "copy_and_formula",
            "required_images",
            "visual_and_rights",
            "ai_label",
            "poster_consistency",
            "reference_integrity"
          ]
        },
        "status": {
          "type": "string",
          "enum": [
            "pending",
            "passed",
            "failed"
          ]
        },
        "message": {
          "type": "string",
          "maxLength": 300
        }
      }
    },
    "PrepareOutfitChannelsRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "audiences",
        "reason"
      ],
      "properties": {
        "audiences": {
          "type": "array",
          "minItems": 2,
          "maxItems": 2,
          "items": {
            "$ref": "#/$defs/ProductionChannelAudience"
          },
          "const": [
            {
              "code": "adult_women",
              "label": "成年女性"
            },
            {
              "code": "adult_men",
              "label": "成年男性"
            }
          ],
          "description": "显式且固定顺序选择两个频道；不接受少选、多选、重复、其他人群或重命名。"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      }
    },
    "ProductionChannelAudience": {
      "description": "管理员明确选择的女装或男装生产频道；不根据账号资料推断。",
      "allOf": [
        {
          "$ref": "#/$defs/Audience"
        },
        {
          "type": "object",
          "properties": {
            "code": {
              "$ref": "#/$defs/ProductionChannelAudienceCode"
            }
          }
        }
      ]
    },
    "ProductionChannelAudienceCode": {
      "type": "string",
      "enum": [
        "adult_women",
        "adult_men"
      ]
    },
    "PublicAlmanacActivities": {
      "type": "array",
      "minItems": 1,
      "maxItems": 40,
      "uniqueItems": true,
      "description": "lunar-javascript 1.7.7 的完整原始术语列表，不截断；没有条目时保留唯一一项“无”。",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 16,
        "pattern": "\\S"
      },
      "if": {
        "contains": {
          "const": "无"
        }
      },
      "then": {
        "maxItems": 1
      }
    },
    "PublicAlmanacDirection": {
      "type": "string",
      "enum": [
        "正北",
        "东北",
        "正东",
        "东南",
        "正南",
        "西南",
        "正西",
        "西北"
      ],
      "description": "按所选日期日干查得的传统方位，不是设备定位或指南针读数。"
    },
    "PublicColorBasis": {
      "type": "object",
      "additionalProperties": false,
      "description": "当日配色使用的依据；calendar.dayElement 始终表示原始历法结果。缺省表示沿用自动依据，不向公开端返回操作者、原因或决定编号。",
      "required": [
        "mode",
        "element",
        "elementLabel"
      ],
      "properties": {
        "mode": {
          "$ref": "#/$defs/DayColorBasisMode"
        },
        "element": {
          "$ref": "#/$defs/ElementCode"
        },
        "elementLabel": {
          "type": "string",
          "enum": [
            "木",
            "火",
            "土",
            "金",
            "水"
          ]
        }
      }
    },
    "PublicContentContext": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "servedFortuneDate",
        "switchBoundary",
        "advancedFromCivilDate"
      ],
      "description": "匿名用户和普通后台当前实际使用的公开内容日期。它只决定内容选择，\n不改变 23:00 命理日、时辰或日历算法。\n",
      "properties": {
        "servedFortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "switchBoundary": {
          "type": "string",
          "const": "18:00"
        },
        "advancedFromCivilDate": {
          "type": "boolean"
        }
      }
    },
    "PublicDailyAlmanac": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "algorithmVersion",
        "xiDirection",
        "caiDirection",
        "yi",
        "ji"
      ],
      "description": "所选日期的公共黄历参考；固定 lunar-javascript 1.7.7、sect=1（节交接当天起算月），与人工配色、个人生辰和请求时辰无关。",
      "properties": {
        "algorithmVersion": {
          "type": "string",
          "const": "daily-almanac-lunar177-sect1-v1"
        },
        "xiDirection": {
          "$ref": "#/$defs/PublicAlmanacDirection"
        },
        "caiDirection": {
          "$ref": "#/$defs/PublicAlmanacDirection"
        },
        "yi": {
          "$ref": "#/$defs/PublicAlmanacActivities"
        },
        "ji": {
          "$ref": "#/$defs/PublicAlmanacActivities"
        }
      },
      "example": {
        "algorithmVersion": "daily-almanac-lunar177-sect1-v1",
        "xiDirection": "东南",
        "caiDirection": "正北",
        "yi": [
          "嫁娶",
          "开光",
          "出行",
          "解除",
          "出火",
          "拆卸",
          "修造",
          "进人口",
          "动土",
          "入宅",
          "移徙",
          "栽种",
          "纳畜",
          "掘井",
          "安葬",
          "除服",
          "成服"
        ],
        "ji": [
          "置产",
          "安床"
        ]
      }
    },
    "PublicDailyEditableField": {
      "type": "string",
      "enum": [
        "fortune.title",
        "fortune.summary",
        "fortune.action",
        "zodiacReadings.rat.headline",
        "zodiacReadings.rat.summary",
        "zodiacReadings.rat.action",
        "zodiacReadings.rat.reminder",
        "zodiacReadings.ox.headline",
        "zodiacReadings.ox.summary",
        "zodiacReadings.ox.action",
        "zodiacReadings.ox.reminder",
        "zodiacReadings.tiger.headline",
        "zodiacReadings.tiger.summary",
        "zodiacReadings.tiger.action",
        "zodiacReadings.tiger.reminder",
        "zodiacReadings.rabbit.headline",
        "zodiacReadings.rabbit.summary",
        "zodiacReadings.rabbit.action",
        "zodiacReadings.rabbit.reminder",
        "zodiacReadings.dragon.headline",
        "zodiacReadings.dragon.summary",
        "zodiacReadings.dragon.action",
        "zodiacReadings.dragon.reminder",
        "zodiacReadings.snake.headline",
        "zodiacReadings.snake.summary",
        "zodiacReadings.snake.action",
        "zodiacReadings.snake.reminder",
        "zodiacReadings.horse.headline",
        "zodiacReadings.horse.summary",
        "zodiacReadings.horse.action",
        "zodiacReadings.horse.reminder",
        "zodiacReadings.goat.headline",
        "zodiacReadings.goat.summary",
        "zodiacReadings.goat.action",
        "zodiacReadings.goat.reminder",
        "zodiacReadings.monkey.headline",
        "zodiacReadings.monkey.summary",
        "zodiacReadings.monkey.action",
        "zodiacReadings.monkey.reminder",
        "zodiacReadings.rooster.headline",
        "zodiacReadings.rooster.summary",
        "zodiacReadings.rooster.action",
        "zodiacReadings.rooster.reminder",
        "zodiacReadings.dog.headline",
        "zodiacReadings.dog.summary",
        "zodiacReadings.dog.action",
        "zodiacReadings.dog.reminder",
        "zodiacReadings.pig.headline",
        "zodiacReadings.pig.summary",
        "zodiacReadings.pig.action",
        "zodiacReadings.pig.reminder",
        "numbers.values",
        "zodiacs.items",
        "almanac.xiDirection",
        "almanac.caiDirection",
        "almanac.yi",
        "almanac.ji"
      ]
    },
    "PublicDailyEditCommand": {
      "oneOf": [
        {
          "$ref": "#/$defs/SetPublicDailyTextCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyNumbersCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyZodiacsCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyDirectionCommand"
        },
        {
          "$ref": "#/$defs/CorrectPublicDailyActivitiesCommand"
        },
        {
          "$ref": "#/$defs/RestorePublicDailyFieldCommand"
        },
        {
          "$ref": "#/$defs/RegeneratePublicDailyCommand"
        }
      ],
      "discriminator": {
        "propertyName": "kind",
        "mapping": {
          "set_public_daily_text": "#/components/schemas/SetPublicDailyTextCommand",
          "correct_public_daily_numbers": "#/components/schemas/CorrectPublicDailyNumbersCommand",
          "correct_public_daily_zodiacs": "#/components/schemas/CorrectPublicDailyZodiacsCommand",
          "correct_public_daily_direction": "#/components/schemas/CorrectPublicDailyDirectionCommand",
          "correct_public_daily_activities": "#/components/schemas/CorrectPublicDailyActivitiesCommand",
          "restore_public_daily_field": "#/components/schemas/RestorePublicDailyFieldCommand",
          "regenerate_public_daily": "#/components/schemas/RegeneratePublicDailyCommand"
        }
      }
    },
    "PublicDailyEditorial": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortuneDate",
        "automatic",
        "overrides"
      ],
      "description": "后台专用的自动基线及按字段人工覆盖；保存在同日内容版本中，不返回公开响应。重新生成更新automatic并保留overrides，逐项恢复只移除指定覆盖。",
      "properties": {
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "automatic": {
          "allOf": [
            {
              "$ref": "#/$defs/PublicDailySummary"
            },
            {
              "required": [
                "zodiacReadings",
                "almanac"
              ]
            }
          ]
        },
        "overrides": {
          "type": "array",
          "maxItems": 57,
          "items": {
            "$ref": "#/$defs/PublicDailyFieldOverride"
          },
          "description": "field不可重复；operator记录真实操作者与时间，计算项原因必填；legacy_snapshot仅保留历史差异，actorId/changedAt/reason均为null。"
        }
      }
    },
    "PublicDailyFieldOverride": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "field",
        "value",
        "reason",
        "actorId",
        "changedAt"
      ],
      "properties": {
        "field": {
          "$ref": "#/$defs/PublicDailyEditableField"
        },
        "value": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 240,
              "pattern": "\\S"
            },
            {
              "type": "array",
              "minItems": 3,
              "maxItems": 3,
              "uniqueItems": true,
              "items": {
                "type": "integer",
                "minimum": 1,
                "maximum": 49
              }
            },
            {
              "type": "array",
              "minItems": 1,
              "maxItems": 40,
              "uniqueItems": true,
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 16,
                "pattern": "\\S"
              }
            }
          ]
        },
        "reason": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 500,
              "pattern": "\\S"
            },
            {
              "type": "null"
            }
          ]
        },
        "actorId": {
          "oneOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        },
        "changedAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "origin": {
          "type": "string",
          "enum": [
            "operator",
            "legacy_snapshot"
          ],
          "description": "缺省operator为本次管理操作；legacy_snapshot为迁移时保留的历史差异，原作者与原修改时间未记录，不能推定为人工修订。"
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "fortune.title",
                  "zodiacReadings.rat.headline",
                  "zodiacReadings.ox.headline",
                  "zodiacReadings.tiger.headline",
                  "zodiacReadings.rabbit.headline",
                  "zodiacReadings.dragon.headline",
                  "zodiacReadings.snake.headline",
                  "zodiacReadings.horse.headline",
                  "zodiacReadings.goat.headline",
                  "zodiacReadings.monkey.headline",
                  "zodiacReadings.rooster.headline",
                  "zodiacReadings.dog.headline",
                  "zodiacReadings.pig.headline"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 32,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "zodiacReadings.rat.action",
                  "zodiacReadings.rat.reminder",
                  "zodiacReadings.ox.action",
                  "zodiacReadings.ox.reminder",
                  "zodiacReadings.tiger.action",
                  "zodiacReadings.tiger.reminder",
                  "zodiacReadings.rabbit.action",
                  "zodiacReadings.rabbit.reminder",
                  "zodiacReadings.dragon.action",
                  "zodiacReadings.dragon.reminder",
                  "zodiacReadings.snake.action",
                  "zodiacReadings.snake.reminder",
                  "zodiacReadings.horse.action",
                  "zodiacReadings.horse.reminder",
                  "zodiacReadings.goat.action",
                  "zodiacReadings.goat.reminder",
                  "zodiacReadings.monkey.action",
                  "zodiacReadings.monkey.reminder",
                  "zodiacReadings.rooster.action",
                  "zodiacReadings.rooster.reminder",
                  "zodiacReadings.dog.action",
                  "zodiacReadings.dog.reminder",
                  "zodiacReadings.pig.action",
                  "zodiacReadings.pig.reminder"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "fortune.summary",
                  "fortune.action"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 160,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "zodiacReadings.rat.summary",
                  "zodiacReadings.ox.summary",
                  "zodiacReadings.tiger.summary",
                  "zodiacReadings.rabbit.summary",
                  "zodiacReadings.dragon.summary",
                  "zodiacReadings.snake.summary",
                  "zodiacReadings.horse.summary",
                  "zodiacReadings.goat.summary",
                  "zodiacReadings.monkey.summary",
                  "zodiacReadings.rooster.summary",
                  "zodiacReadings.dog.summary",
                  "zodiacReadings.pig.summary"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 240,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "const": "numbers.values"
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "array",
                "minItems": 3,
                "maxItems": 3,
                "uniqueItems": true,
                "items": {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 49
                }
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "const": "zodiacs.items"
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "array",
                "minItems": 3,
                "maxItems": 3,
                "uniqueItems": true,
                "items": {
                  "$ref": "#/$defs/PublicDailyZodiacName"
                }
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "almanac.xiDirection",
                  "almanac.caiDirection"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "$ref": "#/$defs/PublicAlmanacDirection"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "almanac.yi",
                  "almanac.ji"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "$ref": "#/$defs/PublicAlmanacActivities"
              }
            }
          }
        },
        {
          "if": {
            "required": [
              "origin"
            ],
            "properties": {
              "origin": {
                "const": "legacy_snapshot"
              }
            }
          },
          "then": {
            "properties": {
              "actorId": {
                "type": "null"
              },
              "changedAt": {
                "type": "null"
              },
              "reason": {
                "type": "null"
              }
            }
          },
          "else": {
            "properties": {
              "actorId": {
                "$ref": "#/$defs/OpaqueId"
              },
              "changedAt": {
                "$ref": "#/$defs/ZonedDateTime"
              }
            },
            "allOf": [
              {
                "if": {
                  "properties": {
                    "field": {
                      "enum": [
                        "fortune.title",
                        "fortune.summary",
                        "fortune.action",
                        "zodiacReadings.rat.headline",
                        "zodiacReadings.rat.summary",
                        "zodiacReadings.rat.action",
                        "zodiacReadings.rat.reminder",
                        "zodiacReadings.ox.headline",
                        "zodiacReadings.ox.summary",
                        "zodiacReadings.ox.action",
                        "zodiacReadings.ox.reminder",
                        "zodiacReadings.tiger.headline",
                        "zodiacReadings.tiger.summary",
                        "zodiacReadings.tiger.action",
                        "zodiacReadings.tiger.reminder",
                        "zodiacReadings.rabbit.headline",
                        "zodiacReadings.rabbit.summary",
                        "zodiacReadings.rabbit.action",
                        "zodiacReadings.rabbit.reminder",
                        "zodiacReadings.dragon.headline",
                        "zodiacReadings.dragon.summary",
                        "zodiacReadings.dragon.action",
                        "zodiacReadings.dragon.reminder",
                        "zodiacReadings.snake.headline",
                        "zodiacReadings.snake.summary",
                        "zodiacReadings.snake.action",
                        "zodiacReadings.snake.reminder",
                        "zodiacReadings.horse.headline",
                        "zodiacReadings.horse.summary",
                        "zodiacReadings.horse.action",
                        "zodiacReadings.horse.reminder",
                        "zodiacReadings.goat.headline",
                        "zodiacReadings.goat.summary",
                        "zodiacReadings.goat.action",
                        "zodiacReadings.goat.reminder",
                        "zodiacReadings.monkey.headline",
                        "zodiacReadings.monkey.summary",
                        "zodiacReadings.monkey.action",
                        "zodiacReadings.monkey.reminder",
                        "zodiacReadings.rooster.headline",
                        "zodiacReadings.rooster.summary",
                        "zodiacReadings.rooster.action",
                        "zodiacReadings.rooster.reminder",
                        "zodiacReadings.dog.headline",
                        "zodiacReadings.dog.summary",
                        "zodiacReadings.dog.action",
                        "zodiacReadings.dog.reminder",
                        "zodiacReadings.pig.headline",
                        "zodiacReadings.pig.summary",
                        "zodiacReadings.pig.action",
                        "zodiacReadings.pig.reminder"
                      ]
                    }
                  }
                },
                "then": {
                  "properties": {
                    "reason": {
                      "type": "null"
                    }
                  }
                },
                "else": {
                  "properties": {
                    "reason": {
                      "type": "string",
                      "minLength": 1,
                      "maxLength": 500,
                      "pattern": "\\S"
                    }
                  }
                }
              }
            ]
          }
        }
      ]
    },
    "PublicDailyFortune": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "title",
        "summary",
        "action",
        "disclaimer",
        "algorithmVersion"
      ],
      "properties": {
        "title": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 32
        },
        "summary": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 160
        },
        "action": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 160
        },
        "disclaimer": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 160
        },
        "algorithmVersion": {
          "type": "string",
          "enum": [
            "public-daily-fortune-v1",
            "public-daily-fortune-v2"
          ]
        }
      }
    },
    "PublicDailyNumberValues": {
      "type": "array",
      "minItems": 3,
      "maxItems": 3,
      "uniqueItems": true,
      "items": {
        "type": "integer",
        "minimum": 1,
        "maximum": 49
      }
    },
    "PublicDailySummary": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "fortune",
        "numbers",
        "zodiacs"
      ],
      "description": "V1历史快照允许缺少生肖解读或黄历；V2总览必须配套V2完整十二生肖和黄历，禁止跨版本混用，不在读取时重算。",
      "allOf": [
        {
          "if": {
            "type": "object",
            "required": [
              "fortune"
            ],
            "properties": {
              "fortune": {
                "type": "object",
                "required": [
                  "algorithmVersion"
                ],
                "properties": {
                  "algorithmVersion": {
                    "const": "public-daily-fortune-v2"
                  }
                }
              }
            }
          },
          "then": {
            "type": "object",
            "required": [
              "zodiacReadings",
              "almanac"
            ],
            "properties": {
              "zodiacReadings": {
                "type": "object",
                "required": [
                  "algorithmVersion"
                ],
                "properties": {
                  "algorithmVersion": {
                    "const": "daily-zodiac-reading-v2"
                  }
                }
              },
              "almanac": {
                "$ref": "#/$defs/PublicDailyAlmanac"
              }
            }
          },
          "else": {
            "type": "object",
            "properties": {
              "zodiacReadings": {
                "type": "object",
                "required": [
                  "algorithmVersion"
                ],
                "properties": {
                  "algorithmVersion": {
                    "const": "daily-zodiac-reading-v1"
                  }
                }
              }
            }
          }
        }
      ],
      "properties": {
        "fortune": {
          "$ref": "#/$defs/PublicDailyFortune"
        },
        "numbers": {
          "$ref": "#/$defs/PublicLuckyNumbers"
        },
        "zodiacs": {
          "$ref": "#/$defs/PublicLuckyZodiacs"
        },
        "zodiacReadings": {
          "description": "新生成内容包含十二生肖解读；旧内容快照可缺失，调用方应展示未准备状态，不在客户端补算。",
          "$ref": "#/$defs/PublicZodiacReadings"
        },
        "almanac": {
          "description": "新生成内容包含喜神方位、财神方位与完整日宜忌；旧快照可缺失，不在读取投影或客户端补算。",
          "$ref": "#/$defs/PublicDailyAlmanac"
        }
      }
    },
    "PublicDailyTextField": {
      "type": "string",
      "enum": [
        "fortune.title",
        "fortune.summary",
        "fortune.action",
        "zodiacReadings.rat.headline",
        "zodiacReadings.rat.summary",
        "zodiacReadings.rat.action",
        "zodiacReadings.rat.reminder",
        "zodiacReadings.ox.headline",
        "zodiacReadings.ox.summary",
        "zodiacReadings.ox.action",
        "zodiacReadings.ox.reminder",
        "zodiacReadings.tiger.headline",
        "zodiacReadings.tiger.summary",
        "zodiacReadings.tiger.action",
        "zodiacReadings.tiger.reminder",
        "zodiacReadings.rabbit.headline",
        "zodiacReadings.rabbit.summary",
        "zodiacReadings.rabbit.action",
        "zodiacReadings.rabbit.reminder",
        "zodiacReadings.dragon.headline",
        "zodiacReadings.dragon.summary",
        "zodiacReadings.dragon.action",
        "zodiacReadings.dragon.reminder",
        "zodiacReadings.snake.headline",
        "zodiacReadings.snake.summary",
        "zodiacReadings.snake.action",
        "zodiacReadings.snake.reminder",
        "zodiacReadings.horse.headline",
        "zodiacReadings.horse.summary",
        "zodiacReadings.horse.action",
        "zodiacReadings.horse.reminder",
        "zodiacReadings.goat.headline",
        "zodiacReadings.goat.summary",
        "zodiacReadings.goat.action",
        "zodiacReadings.goat.reminder",
        "zodiacReadings.monkey.headline",
        "zodiacReadings.monkey.summary",
        "zodiacReadings.monkey.action",
        "zodiacReadings.monkey.reminder",
        "zodiacReadings.rooster.headline",
        "zodiacReadings.rooster.summary",
        "zodiacReadings.rooster.action",
        "zodiacReadings.rooster.reminder",
        "zodiacReadings.dog.headline",
        "zodiacReadings.dog.summary",
        "zodiacReadings.dog.action",
        "zodiacReadings.dog.reminder",
        "zodiacReadings.pig.headline",
        "zodiacReadings.pig.summary",
        "zodiacReadings.pig.action",
        "zodiacReadings.pig.reminder"
      ]
    },
    "PublicDailyZodiacName": {
      "type": "string",
      "enum": [
        "鼠",
        "牛",
        "虎",
        "兔",
        "龙",
        "蛇",
        "马",
        "羊",
        "猴",
        "鸡",
        "狗",
        "猪"
      ]
    },
    "PublicDailyZodiacNames": {
      "type": "array",
      "minItems": 3,
      "maxItems": 3,
      "uniqueItems": true,
      "items": {
        "$ref": "#/$defs/PublicDailyZodiacName"
      }
    },
    "PublicImageAsset": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "assetId",
        "url",
        "width",
        "height",
        "mediaType",
        "altText",
        "aiGenerated",
        "aiDisclosure"
      ],
      "properties": {
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "url": {
          "type": "string",
          "description": "HTTP(S)完整地址或站内图片交付路径；不接受协议相对地址和其他协议。",
          "anyOf": [
            {
              "type": "string",
              "format": "uri",
              "pattern": "^https?://[^\\s\\\\]+$"
            },
            {
              "type": "string",
              "pattern": "^/api/v1/image-assets/[A-Za-z0-9._~%-]+$"
            }
          ]
        },
        "width": {
          "type": "integer",
          "minimum": 1
        },
        "height": {
          "type": "integer",
          "minimum": 1
        },
        "mediaType": {
          "type": "string",
          "enum": [
            "image/avif",
            "image/webp",
            "image/jpeg",
            "image/png"
          ]
        },
        "altText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        },
        "aiGenerated": {
          "type": "boolean"
        },
        "aiDisclosure": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 100
            },
            {
              "type": "null"
            }
          ]
        }
      }
    },
    "PublicLook": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "lookId",
        "formulaId",
        "requiredForPublish",
        "sortOrder",
        "title",
        "scenario",
        "audience",
        "coverImage",
        "detailImages",
        "items",
        "alternatives"
      ],
      "properties": {
        "lookId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "formulaId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "requiredForPublish": {
          "type": "boolean"
        },
        "sortOrder": {
          "type": "integer",
          "minimum": 1,
          "maximum": 3
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80
        },
        "scenario": {
          "$ref": "#/$defs/Scenario"
        },
        "audience": {
          "$ref": "#/$defs/Audience"
        },
        "coverImage": {
          "$ref": "#/$defs/PublicImageAsset"
        },
        "detailImages": {
          "type": "array",
          "maxItems": 4,
          "items": {
            "$ref": "#/$defs/PublicImageAsset"
          }
        },
        "items": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/GarmentItem"
          }
        },
        "alternatives": {
          "type": "array",
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/LookAlternative"
          }
        }
      }
    },
    "PublicLuckyNumbers": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "algorithmVersion",
        "count",
        "pool",
        "values"
      ],
      "properties": {
        "algorithmVersion": {
          "type": "string",
          "const": "date-seed-sha256-v1-compatible"
        },
        "count": {
          "type": "integer",
          "const": 3
        },
        "pool": {
          "type": "integer",
          "const": 49
        },
        "values": {
          "type": "array",
          "minItems": 3,
          "maxItems": 3,
          "uniqueItems": true,
          "items": {
            "type": "integer",
            "minimum": 1,
            "maximum": 49
          }
        }
      }
    },
    "PublicLuckyZodiacEntry": {
      "type": "object",
      "allOf": [
        {
          "$ref": "#/$defs/PublicZodiacIdentityConstraint"
        }
      ],
      "additionalProperties": false,
      "required": [
        "name",
        "iconKey"
      ],
      "properties": {
        "name": {
          "type": "string",
          "enum": [
            "鼠",
            "牛",
            "虎",
            "兔",
            "龙",
            "蛇",
            "马",
            "羊",
            "猴",
            "鸡",
            "狗",
            "猪"
          ]
        },
        "iconKey": {
          "type": "string",
          "pattern": "^zodiac-[鼠牛虎兔龙蛇马羊猴鸡狗猪]$"
        }
      }
    },
    "PublicLuckyZodiacs": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "algorithmVersion",
        "items"
      ],
      "properties": {
        "algorithmVersion": {
          "type": "string",
          "const": "daily-zodiac-relations-v1"
        },
        "items": {
          "type": "array",
          "minItems": 3,
          "maxItems": 3,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/PublicLuckyZodiacEntry"
          }
        }
      }
    },
    "PublicZodiacIdentityConstraint": {
      "type": "object",
      "required": [
        "name",
        "iconKey"
      ],
      "description": "已知生肖名称与图标键必须对应；生肖名称范围由调用方条目的 properties 约束。",
      "allOf": [
        {
          "if": {
            "properties": {
              "name": {
                "const": "鼠"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-鼠"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "牛"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-牛"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "虎"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-虎"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "兔"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-兔"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "龙"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-龙"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "蛇"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-蛇"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "马"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-马"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "羊"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-羊"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "猴"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-猴"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "鸡"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-鸡"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "狗"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-狗"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "name": {
                "const": "猪"
              }
            }
          },
          "then": {
            "properties": {
              "iconKey": {
                "const": "zodiac-猪"
              }
            }
          }
        }
      ]
    },
    "PublicZodiacReadingEntry": {
      "type": "object",
      "allOf": [
        {
          "$ref": "#/$defs/PublicZodiacIdentityConstraint"
        }
      ],
      "additionalProperties": false,
      "required": [
        "name",
        "iconKey",
        "headline",
        "summary",
        "action",
        "reminder"
      ],
      "description": "单个生肖的公共日期解读，不代表个人八字或经过验证的现实预测。",
      "properties": {
        "name": {
          "type": "string",
          "enum": [
            "鼠",
            "牛",
            "虎",
            "兔",
            "龙",
            "蛇",
            "马",
            "羊",
            "猴",
            "鸡",
            "狗",
            "猪"
          ]
        },
        "iconKey": {
          "type": "string",
          "pattern": "^zodiac-[鼠牛虎兔龙蛇马羊猴鸡狗猪]$"
        },
        "headline": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 32
        },
        "summary": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 240
        },
        "action": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 120
        },
        "reminder": {
          "type": "string",
          "minLength": 1,
          "pattern": "\\S",
          "maxLength": 120
        }
      },
      "example": {
        "name": "兔",
        "iconKey": "zodiac-兔",
        "headline": "携手推进",
        "summary": "今天可以把沟通与协作放在前面，先说清共同目标，再一起完成一件具体的事。安排上留出讨论和调整的时间，不必急着一次解决所有问题。把已经答应的小事做稳，让节奏更从容。",
        "action": "约一次简短沟通，把下一步写清楚。",
        "reminder": "合作也需要明确边界，不替别人承担全部任务。"
      }
    },
    "PublicZodiacReadings": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "algorithmVersion",
        "items"
      ],
      "description": "十二生肖各一条，按鼠牛虎兔龙蛇马羊猴鸡狗猪展示；与所属每日内容共用日期和版本。规则版本只供兼容与追溯，不作为首页文案。",
      "properties": {
        "algorithmVersion": {
          "type": "string",
          "enum": [
            "daily-zodiac-reading-v1",
            "daily-zodiac-reading-v2"
          ]
        },
        "items": {
          "type": "array",
          "minItems": 12,
          "maxItems": 12,
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/PublicZodiacReadingEntry"
          },
          "allOf": [
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "鼠"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "牛"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "虎"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "兔"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "龙"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "蛇"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "马"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "羊"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "猴"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "鸡"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "狗"
                  }
                }
              }
            },
            {
              "contains": {
                "type": "object",
                "required": [
                  "name"
                ],
                "properties": {
                  "name": {
                    "const": "猪"
                  }
                }
              }
            }
          ]
        }
      }
    },
    "RegeneratePublicDailyCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "regenerate_public_daily"
        }
      }
    },
    "ReplaceImageCoverCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "imageSlot",
        "assetId"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "replace_image_cover"
        },
        "imageSlot": {
          "$ref": "#/$defs/DailyImageSlot"
        },
        "assetId": {
          "$ref": "#/$defs/OpaqueId"
        }
      },
      "description": "assetId 必须是当前订正草稿、同一 fortuneDate 且归属同一 imageSlot 的候选素材。\n服务端采用候选的权威元数据并追加或去重 visual_and_rights.assets 后再替换封面。\n"
    },
    "RequestContext": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "responseGeneratedAt",
        "civilDate",
        "fortuneDate",
        "shichen",
        "timezone",
        "dayBoundary",
        "crossedDayBoundary"
      ],
      "properties": {
        "responseGeneratedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        },
        "civilDate": {
          "type": "string",
          "format": "date"
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "shichen": {
          "type": "string",
          "enum": [
            "子",
            "丑",
            "寅",
            "卯",
            "辰",
            "巳",
            "午",
            "未",
            "申",
            "酉",
            "戌",
            "亥"
          ]
        },
        "timezone": {
          "type": "string",
          "const": "Asia/Shanghai"
        },
        "dayBoundary": {
          "type": "string",
          "const": "23:00"
        },
        "crossedDayBoundary": {
          "type": "boolean"
        }
      }
    },
    "RequestImageSlotGenerationRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "reason"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/ProductionChannelAudience",
          "description": "仅重试此频道的指定槽位；省略时保留旧 legacy 槽位行为。"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        }
      }
    },
    "RequiredAlternativeImageSlotProduction": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "imageSlot",
        "status",
        "deliveryReady",
        "attempts",
        "attemptLimit",
        "lastError",
        "nextAttemptAt",
        "canRetry"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/Audience",
          "description": "频道化生产槽位所属人群；旧单频道生产状态可省略。"
        },
        "imageSlot": {
          "type": "string",
          "const": "required_alternative"
        },
        "status": {
          "type": "string",
          "enum": [
            "pending",
            "ready",
            "failed"
          ]
        },
        "deliveryReady": {
          "type": "boolean",
          "description": "该槽位已有显式选择的候选，可用于冻结发布；与当前 generation 状态分开计算。"
        },
        "attempts": {
          "type": "integer",
          "minimum": 0
        },
        "attemptLimit": {
          "type": "integer",
          "minimum": 0
        },
        "lastError": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 2000
            },
            {
              "type": "null"
            }
          ]
        },
        "nextAttemptAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "canRetry": {
          "type": "boolean"
        }
      }
    },
    "RequiredImageReadiness": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "requiredCount",
        "modelReadyCount",
        "deliverySafeCount"
      ],
      "properties": {
        "requiredCount": {
          "type": "integer",
          "const": 2
        },
        "modelReadyCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2,
          "description": "仍可交付的必备模特封面数量；安全降级素材不计入。"
        },
        "deliverySafeCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2,
          "description": "有原图或同快照安全降级素材的必备槽位数量。"
        }
      }
    },
    "RequiredPrimaryImageSlotProduction": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "imageSlot",
        "status",
        "deliveryReady",
        "attempts",
        "attemptLimit",
        "lastError",
        "nextAttemptAt",
        "canRetry"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/Audience",
          "description": "频道化生产槽位所属人群；旧单频道生产状态可省略。"
        },
        "imageSlot": {
          "type": "string",
          "const": "required_primary"
        },
        "status": {
          "type": "string",
          "enum": [
            "pending",
            "ready",
            "failed"
          ]
        },
        "deliveryReady": {
          "type": "boolean",
          "description": "该槽位已有显式选择的候选，可用于冻结发布；与当前 generation 状态分开计算。"
        },
        "attempts": {
          "type": "integer",
          "minimum": 0
        },
        "attemptLimit": {
          "type": "integer",
          "minimum": 0
        },
        "lastError": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 2000
            },
            {
              "type": "null"
            }
          ]
        },
        "nextAttemptAt": {
          "oneOf": [
            {
              "$ref": "#/$defs/ZonedDateTime"
            },
            {
              "type": "null"
            }
          ]
        },
        "canRetry": {
          "type": "boolean"
        }
      }
    },
    "RestoreAutomaticDayColorBasisRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode",
        "reason"
      ],
      "properties": {
        "mode": {
          "type": "string",
          "const": "automatic"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      }
    },
    "RestorePublicDailyFieldCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "field"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "restore_public_daily_field"
        },
        "field": {
          "$ref": "#/$defs/PublicDailyEditableField"
        }
      }
    },
    "RightsRecord": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "rightsRecordId",
        "kind",
        "reference",
        "recordedAt"
      ],
      "properties": {
        "rightsRecordId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "kind": {
          "type": "string",
          "enum": [
            "license",
            "terms_snapshot",
            "purchase_receipt",
            "consent",
            "internal_record"
          ]
        },
        "reference": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "\\S"
        },
        "recordedAt": {
          "$ref": "#/$defs/ZonedDateTime"
        }
      }
    },
    "SaveOutfitFavorite": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "contentVersion"
      ],
      "properties": {
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        }
      }
    },
    "SaveOutfitImageProfileRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "definition",
        "confirmed",
        "reuseEnabled",
        "reason"
      ],
      "properties": {
        "definition": {
          "$ref": "#/$defs/OutfitImageProfileDefinition"
        },
        "confirmed": {
          "type": "boolean"
        },
        "reuseEnabled": {
          "type": "boolean"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000,
          "pattern": ".*\\S.*"
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "confirmed": {
                "const": true
              }
            },
            "required": [
              "confirmed"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "definition": {
                "properties": {
                  "planVersions": {
                    "minItems": 1
                  }
                },
                "type": "object",
                "additionalProperties": true
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "SaveOutfitTemplateRequest": {
      "$ref": "#/$defs/CreateOutfitTemplateRequest"
    },
    "Scenario": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "code",
        "label"
      ],
      "properties": {
        "code": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "label": {
          "type": "string",
          "minLength": 1,
          "maxLength": 32
        }
      }
    },
    "SelectDayOutfitRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "planVersion",
        "assetId",
        "allowRecentReuse",
        "reason"
      ],
      "properties": {
        "audience": {
          "$ref": "#/$defs/ProductionChannelAudience",
          "description": "必须对应 draft.audience_channels 中已存在的频道；频道草稿不得省略，旧无频道草稿省略保持 legacy。"
        },
        "savePendingInspection": {
          "type": "boolean",
          "deprecated": true,
          "description": "兼容旧调用，默认false。Issue"
        },
        "planVersion": {
          "$ref": "#/$defs/OpaqueId"
        },
        "assetId": {
          "anyOf": [
            {
              "$ref": "#/$defs/OpaqueId"
            },
            {
              "type": "null"
            }
          ]
        },
        "allowRecentReuse": {
          "type": "boolean"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      },
      "description": "只选择具体方案及匹配素材；assetId=null 明确请求缺图生成。allowRecentReuse 只放宽轮换软偏好，不能放宽颜色与素材安全；savePendingInspection 仅保存待重新确认的日期草稿，不获得复用或发布资格。服务端重新校验已读候选。事务保存成功后返回，尚未替换公开版本。",
      "allOf": [
        {
          "if": {
            "properties": {
              "savePendingInspection": {
                "const": true
              }
            },
            "required": [
              "savePendingInspection"
            ],
            "type": "object",
            "additionalProperties": true
          },
          "then": {
            "properties": {
              "assetId": {
                "type": "string"
              }
            },
            "type": "object",
            "additionalProperties": true
          }
        }
      ]
    },
    "SetBalanceSuggestionDescriptionCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "description"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_balance_suggestion_description"
        },
        "description": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetBasisDisclaimerCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "disclaimer"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_basis_disclaimer"
        },
        "disclaimer": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetDayColorBasisRequest": {
      "oneOf": [
        {
          "$ref": "#/$defs/SetManualDayColorBasisRequest"
        },
        {
          "$ref": "#/$defs/RestoreAutomaticDayColorBasisRequest"
        }
      ]
    },
    "SetManualDayColorBasisRequest": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode",
        "element",
        "reason"
      ],
      "properties": {
        "mode": {
          "type": "string",
          "const": "manual"
        },
        "element": {
          "$ref": "#/$defs/ElementCode"
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetOutfitFormulaDisclaimerCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "formulaId",
        "disclaimer"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_outfit_formula_disclaimer"
        },
        "formulaId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "disclaimer": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetOutfitFormulaTitleCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "formulaId",
        "title"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_outfit_formula_title"
        },
        "formulaId": {
          "$ref": "#/$defs/OpaqueId"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 80,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetOutfitTemplateAvailabilityRequest": {
      "$ref": "#/$defs/FreezeOutfitTemplateRequest"
    },
    "SetPublicDailyTextCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "field",
        "value"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_public_daily_text"
        },
        "field": {
          "$ref": "#/$defs/PublicDailyTextField"
        },
        "value": {
          "type": "string",
          "minLength": 1,
          "maxLength": 240,
          "pattern": "\\S"
        }
      },
      "allOf": [
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "fortune.title",
                  "zodiacReadings.rat.headline",
                  "zodiacReadings.ox.headline",
                  "zodiacReadings.tiger.headline",
                  "zodiacReadings.rabbit.headline",
                  "zodiacReadings.dragon.headline",
                  "zodiacReadings.snake.headline",
                  "zodiacReadings.horse.headline",
                  "zodiacReadings.goat.headline",
                  "zodiacReadings.monkey.headline",
                  "zodiacReadings.rooster.headline",
                  "zodiacReadings.dog.headline",
                  "zodiacReadings.pig.headline"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 32,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "zodiacReadings.rat.action",
                  "zodiacReadings.rat.reminder",
                  "zodiacReadings.ox.action",
                  "zodiacReadings.ox.reminder",
                  "zodiacReadings.tiger.action",
                  "zodiacReadings.tiger.reminder",
                  "zodiacReadings.rabbit.action",
                  "zodiacReadings.rabbit.reminder",
                  "zodiacReadings.dragon.action",
                  "zodiacReadings.dragon.reminder",
                  "zodiacReadings.snake.action",
                  "zodiacReadings.snake.reminder",
                  "zodiacReadings.horse.action",
                  "zodiacReadings.horse.reminder",
                  "zodiacReadings.goat.action",
                  "zodiacReadings.goat.reminder",
                  "zodiacReadings.monkey.action",
                  "zodiacReadings.monkey.reminder",
                  "zodiacReadings.rooster.action",
                  "zodiacReadings.rooster.reminder",
                  "zodiacReadings.dog.action",
                  "zodiacReadings.dog.reminder",
                  "zodiacReadings.pig.action",
                  "zodiacReadings.pig.reminder"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 120,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "fortune.summary",
                  "fortune.action"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 160,
                "pattern": "\\S"
              }
            }
          }
        },
        {
          "if": {
            "properties": {
              "field": {
                "enum": [
                  "zodiacReadings.rat.summary",
                  "zodiacReadings.ox.summary",
                  "zodiacReadings.tiger.summary",
                  "zodiacReadings.rabbit.summary",
                  "zodiacReadings.dragon.summary",
                  "zodiacReadings.snake.summary",
                  "zodiacReadings.horse.summary",
                  "zodiacReadings.goat.summary",
                  "zodiacReadings.monkey.summary",
                  "zodiacReadings.rooster.summary",
                  "zodiacReadings.dog.summary",
                  "zodiacReadings.pig.summary"
                ]
              }
            }
          },
          "then": {
            "properties": {
              "value": {
                "type": "string",
                "minLength": 1,
                "maxLength": 240,
                "pattern": "\\S"
              }
            }
          }
        }
      ]
    },
    "SetShareCopyCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "copyText"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_share_copy"
        },
        "copyText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": ".*\\S.*"
        }
      }
    },
    "SetTierExplanationCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "kind",
        "tierCode",
        "explanation"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "const": "set_tier_explanation"
        },
        "tierCode": {
          "$ref": "#/$defs/TierCode"
        },
        "explanation": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300,
          "pattern": ".*\\S.*"
        }
      }
    },
    "ShareContent": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "summaryText",
        "copyText",
        "posterTemplateVersion",
        "posterJobEndpoint"
      ],
      "properties": {
        "summaryText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "copyText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        },
        "posterTemplateVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "posterJobEndpoint": {
          "type": "string",
          "const": "/api/v1/poster-jobs"
        }
      }
    },
    "StateTransition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "contentVersion",
        "fromState",
        "toState"
      ],
      "properties": {
        "contentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "fromState": {
          "$ref": "#/$defs/ContentState"
        },
        "toState": {
          "$ref": "#/$defs/ContentState"
        }
      }
    },
    "Tier": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "rank",
        "tierCode",
        "algorithmLabel",
        "displayLabel",
        "displaySection",
        "element",
        "elementLabel",
        "colors",
        "relationText",
        "explanation"
      ],
      "properties": {
        "rank": {
          "type": "integer",
          "minimum": 1,
          "maximum": 5
        },
        "tierCode": {
          "$ref": "#/$defs/TierCode"
        },
        "algorithmLabel": {
          "type": "string",
          "enum": [
            "大吉",
            "次吉",
            "平",
            "较差",
            "不利"
          ]
        },
        "displayLabel": {
          "type": "string",
          "enum": [
            "今日优先",
            "稳妥选择",
            "日常可穿",
            "注意"
          ]
        },
        "displaySection": {
          "type": "string",
          "enum": [
            "primary",
            "attention"
          ],
          "description": "大吉、次吉、平为 `primary`；较差和不利为 `attention`。\n网页按此字段合并展示，不自行重算五行关系。\n"
        },
        "element": {
          "$ref": "#/$defs/ElementCode"
        },
        "elementLabel": {
          "type": "string",
          "enum": [
            "木",
            "火",
            "土",
            "金",
            "水"
          ]
        },
        "colors": {
          "type": "array",
          "minItems": 1,
          "maxItems": 12,
          "items": {
            "$ref": "#/$defs/ColorRef"
          }
        },
        "relationText": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "explanation": {
          "type": "string",
          "minLength": 1,
          "maxLength": 300
        }
      }
    },
    "TierCode": {
      "type": "string",
      "enum": [
        "da_ji",
        "ci_ji",
        "ping",
        "jiao_cha",
        "bu_li"
      ]
    },
    "UserAccountRequest": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "action": {
          "type": "string",
          "enum": [
            "request_deletion",
            "cancel_deletion"
          ]
        },
        "reason": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500
        }
      },
      "required": [
        "revision",
        "action",
        "reason"
      ]
    },
    "UserAccountStatus": {
      "type": "string",
      "enum": [
        "active",
        "suspended",
        "closed"
      ]
    },
    "UserAudience": {
      "type": "string",
      "enum": [
        "all",
        "women",
        "men"
      ]
    },
    "UserFeedback": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "userId": {
          "anyOf": [
            {
              "type": "string",
              "format": "uuid"
            },
            {
              "type": "null"
            }
          ]
        },
        "category": {
          "type": "string",
          "enum": [
            "content_error",
            "product_feedback"
          ]
        },
        "message": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "contentVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "lookId": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "status": {
          "type": "string",
          "enum": [
            "received",
            "in_progress",
            "resolved"
          ]
        },
        "handlingNote": {
          "type": "string",
          "minLength": 0,
          "maxLength": 2000
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "updatedAt": {
          "type": "string",
          "format": "date-time"
        }
      },
      "required": [
        "id",
        "userId",
        "category",
        "message",
        "fortuneDate",
        "contentVersion",
        "lookId",
        "status",
        "handlingNote",
        "revision",
        "createdAt",
        "updatedAt"
      ]
    },
    "UserFeedbackCreate": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "category": {
          "type": "string",
          "enum": [
            "content_error",
            "product_feedback"
          ]
        },
        "message": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2000
        },
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "contentVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        },
        "lookId": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "category",
        "message",
        "fortuneDate",
        "contentVersion",
        "lookId"
      ]
    },
    "UserFeedbackList": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/UserFeedback"
          },
          "maxItems": 20
        },
        "total": {
          "type": "integer",
          "minimum": 0
        },
        "nextOffset": {
          "anyOf": [
            {
              "type": "integer",
              "minimum": 0
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "items",
        "total",
        "nextOffset"
      ]
    },
    "UserPointAward": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "awarded": {
          "type": "integer",
          "minimum": 0
        },
        "balance": {
          "type": "integer",
          "minimum": 0
        },
        "dailyEarned": {
          "type": "integer",
          "minimum": 0
        },
        "dailyLimit": {
          "type": "integer",
          "minimum": 0
        },
        "date": {
          "type": "string",
          "format": "date"
        }
      },
      "required": [
        "awarded",
        "balance",
        "dailyEarned",
        "dailyLimit",
        "date"
      ]
    },
    "UserPointEventCreate": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "$ref": "#/$defs/UserPointKind"
        }
      },
      "required": [
        "kind"
      ]
    },
    "UserPointKind": {
      "type": "string",
      "enum": [
        "add_to_mini_program",
        "share_friend",
        "share_timeline"
      ]
    },
    "UserPoints": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "balance": {
          "type": "integer",
          "minimum": 0
        },
        "dailyEarned": {
          "type": "integer",
          "minimum": 0
        },
        "dailyLimit": {
          "type": "integer",
          "minimum": 0
        },
        "date": {
          "type": "string",
          "format": "date"
        }
      },
      "required": [
        "balance",
        "dailyEarned",
        "dailyLimit",
        "date"
      ]
    },
    "UserPreferenceAvailability": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "audience": {
          "$ref": "#/$defs/UserAudience"
        },
        "enabled": {
          "type": "boolean",
          "description": "women和men可以选择，all仅为旧客户端保留且禁用。可选性独立于当日配图数量。"
        },
        "message": {
          "type": "string",
          "minLength": 0,
          "maxLength": 200
        }
      },
      "required": [
        "audience",
        "enabled",
        "message"
      ]
    },
    "UserPreferences": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "audience": {
          "$ref": "#/$defs/UserAudience",
          "description": "women和men是用户已选择的频道。all是未选择的历史兼容值。"
        },
        "scenes": {
          "type": "array",
          "maxItems": 2,
          "uniqueItems": true,
          "items": {
            "type": "string",
            "enum": [
              "commute",
              "casual"
            ]
          }
        },
        "audienceConfirmationVersion": {
          "type": "integer",
          "minimum": 1,
          "maximum": 9007199254740991,
          "description": "用户已确认的穿搭频道引导版本。旧记录可省略。明确确认时随women或men提交当前版本，普通资料更新省略时保留已有版本。"
        }
      },
      "required": [
        "audience",
        "scenes"
      ]
    },
    "UserProfile": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "type": "string",
          "format": "uuid"
        },
        "nickname": {
          "type": "string",
          "minLength": 0,
          "maxLength": 32
        },
        "avatarDataUrl": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 0,
              "maxLength": 120100,
              "pattern": "^data:image/jpeg;base64,[A-Za-z0-9+/=]+$"
            },
            {
              "type": "null"
            }
          ]
        },
        "preferences": {
          "$ref": "#/$defs/UserPreferences"
        },
        "status": {
          "$ref": "#/$defs/UserAccountStatus"
        },
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "createdAt": {
          "type": "string",
          "format": "date-time"
        },
        "lastLoginAt": {
          "type": "string",
          "format": "date-time"
        },
        "deletionRequestedAt": {
          "anyOf": [
            {
              "type": "string",
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "id",
        "nickname",
        "avatarDataUrl",
        "preferences",
        "status",
        "revision",
        "createdAt",
        "lastLoginAt",
        "deletionRequestedAt"
      ]
    },
    "UserProfileResponse": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "profile": {
          "$ref": "#/$defs/UserProfile"
        },
        "audienceOptions": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/UserPreferenceAvailability"
          },
          "maxItems": 3
        }
      },
      "required": [
        "profile",
        "audienceOptions"
      ]
    },
    "UserProfileUpdate": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "revision": {
          "type": "integer",
          "minimum": 1
        },
        "nickname": {
          "type": "string",
          "minLength": 0,
          "maxLength": 32
        },
        "preferences": {
          "$ref": "#/$defs/UserPreferences",
          "description": "省略时保留账号当前偏好。旧客户端传入all时仅可保留账号原有的未选择状态。"
        },
        "avatarBase64": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 0,
              "maxLength": 350000,
              "pattern": "^[A-Za-z0-9+/=]*$"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "revision",
        "nickname"
      ]
    },
    "UserRecommendation": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "fortuneDate": {
          "$ref": "#/$defs/FortuneDate"
        },
        "contentVersion": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 128
            },
            {
              "type": "null"
            }
          ]
        },
        "preferences": {
          "$ref": "#/$defs/UserPreferences"
        },
        "looks": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/PublicLook"
          },
          "maxItems": 3
        },
        "availableCount": {
          "type": "integer",
          "minimum": 0
        },
        "targetCount": {
          "type": "integer",
          "const": 3
        },
        "status": {
          "type": "string",
          "enum": [
            "ready",
            "insufficient",
            "unavailable"
          ]
        },
        "message": {
          "type": "string",
          "minLength": 0,
          "maxLength": 500
        },
        "excluded": {
          "type": "array",
          "items": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "lookId": {
                "type": "string",
                "minLength": 1,
                "maxLength": 128
              },
              "reason": {
                "type": "string",
                "minLength": 1,
                "maxLength": 100
              }
            },
            "required": [
              "lookId",
              "reason"
            ]
          },
          "maxItems": 3
        }
      },
      "required": [
        "fortuneDate",
        "contentVersion",
        "preferences",
        "looks",
        "availableCount",
        "targetCount",
        "status",
        "message",
        "excluded"
      ]
    },
    "VersionResolution": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "expectedContentVersion",
        "servedContentVersion",
        "versionChanged",
        "reason"
      ],
      "properties": {
        "expectedContentVersion": {
          "$ref": "#/$defs/NullableContentVersion"
        },
        "servedContentVersion": {
          "$ref": "#/$defs/ContentVersion"
        },
        "versionChanged": {
          "type": "boolean"
        },
        "reason": {
          "type": "string",
          "enum": [
            "current",
            "replaced",
            "rolled_back",
            "withdrawn"
          ]
        }
      }
    },
    "VisualAndRightsModule": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "looks",
        "assets",
        "rightsRecords",
        "assetManifestVersion"
      ],
      "properties": {
        "looks": {
          "type": "array",
          "minItems": 2,
          "maxItems": 3,
          "description": "2至3套，必须有required_primary，另外可为required_alternative或optional；每个槽位最多一套，lookId、sortOrder和coverAssetId唯一。缺混色备选时主方案与第三套可先展示，保留1/3顺序。",
          "items": {
            "$ref": "#/$defs/LookDraft"
          }
        },
        "assets": {
          "type": "array",
          "minItems": 2,
          "items": {
            "$ref": "#/$defs/AdminImageAsset"
          }
        },
        "rightsRecords": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/RightsRecord"
          }
        },
        "assetManifestVersion": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128
        }
      }
    },
    "ZonedDateTime": {
      "type": "string",
      "format": "date-time",
      "example": "2026-07-14T23:30:00+08:00"
    }
  }
} as const;

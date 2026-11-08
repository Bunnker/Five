import type { components } from "@five/api-contract";
import { isReviewedColorCode, reviewedColorPalette } from "../../../lib/color-palette";
import { colorRoleLabels, garmentLabels, weightLabels } from "./outfit-library-labels";

export type PromptSource =
  | {
      kind: "template";
      definition: components["schemas"]["OutfitTemplateDefinition"];
      label: string;
    }
  | { kind: "plan"; definition: components["schemas"]["OutfitPlanDefinition"]; label: string };
export type PromptColorRole = components["schemas"]["OutfitColorRole"];

export const promptBackgrounds = {
  studio: {
    label: "浅灰摄影棚",
    text: "浅中性灰摄影棚与干净地面，背景简洁，服装与背景有清楚的明度分离，保留脚下柔和接触阴影。",
  },
  street: {
    label: "安静街景",
    text: "安静的现代建筑步道，墙面和地面色彩低饱和、无文字标识，远处环境轻微虚化，视觉中心始终是穿搭。",
  },
  window: {
    label: "室内窗边",
    text: "简洁的室内窗边，背景为浅中性色墙面，窗光柔和，地面平整，仅保留必要的空间线条。",
  },
} as const;
export const promptPoses = {
  front: {
    label: "正面自然站姿",
    text: "身体正面朝向镜头，重心自然放在一条腿，双脚稍微错开且均有清晰轮廓。手臂与衣身留少量空隙，双手自然放松，呈现腰线、袖口和裤型或裙型。",
  },
  angle: {
    label: "轻微侧身",
    text: "身体相对镜头轻微侧转约20度，脸自然看向镜头，前后层次清晰。两条腿、鞋尖与鞋跟的关系自然，姿态舒展，衣物正面和侧面结构都能辨认。",
  },
  walking: {
    label: "轻步行走",
    text: "以小步幅自然向前行走，动作定格清晰，前后脚均完整入镜。衣摆有轻微真实动态，双手与肢体自然，避免夸张步幅遮住衣物轮廓。",
  },
} as const;

export const promptModelProfiles = {
  young_fresh: {
    label: "年轻清新",
    text: "约27—34岁的成年模特，面容清爽耐看，眼神明亮，轻淡妆容，发型利落自然，笑容轻松；正常真实身材，不极瘦、不拉长腿、不做网红磨皮。",
  },
  mature_elegant: {
    label: "成熟气质",
    text: "约38—48岁的成年模特，五官有辨识度，神态从容，笑容自然，发型和服装体现成熟审美；保留真实皮肤纹理和自然年龄感，不显老化、不强行年轻化。",
  },
  natural_approachable: {
    label: "自然耐看",
    text: "成年模特，五官自然、比例真实、仪态放松，第一眼舒服，第二眼能看清衣服；轻淡妆容、自然发型，不过度修图，不使用刻意性感、冷脸或高定走秀姿势。",
  },
} as const;

export interface ManualPromptSettings {
  colors: Partial<Record<PromptColorRole, string>>;
  background: keyof typeof promptBackgrounds;
  pose: keyof typeof promptPoses;
  beautyProfile: keyof typeof promptModelProfiles;
  modelNotes: string;
  extra: string;
  useReference: boolean;
}

export function initialPromptSettings(): ManualPromptSettings {
  return {
    colors: {},
    background: "studio",
    pose: "front",
    beautyProfile: "natural_approachable",
    modelNotes: "",
    extra: "",
    useReference: false,
  };
}

export function templatePromptRoles(source: PromptSource): PromptColorRole[] {
  if (source.kind === "plan") return [];
  return [...new Set(source.definition.parts.map((part) => part.colorRole))];
}

/** Text presentation only: preserves the selected outfit and does not decide day eligibility. */
export function buildManualImagePrompt(source: PromptSource, settings: ManualPromptSettings) {
  const definition = source.definition;
  const missing: string[] = [];
  const layers = {
    base: "内搭",
    outer: "外层",
    standalone: "主体衣物",
    accessory: "鞋包配饰",
  } as const;
  const parts =
    source.kind === "plan"
      ? source.definition.parts
      : source.definition.parts.map(({ colorRole, ...part }) => ({
          ...part,
          colors: [{ role: colorRole, colorCode: settings.colors[colorRole] ?? "" }],
        }));
  const garmentLines = parts.map((part, index) => {
    const colors = part.colors.map(({ role, colorCode }) => {
      if (!isReviewedColorCode(colorCode)) {
        missing.push(`${part.itemName}的${colorRoleLabels[role]}`);
        return `【待选择${colorRoleLabels[role]}】`;
      }
      const color = reviewedColorPalette[colorCode];
      return `${color.name}（${colorRoleLabels[role]}，近似参考色 ${color.value}）`;
    });
    return `${index + 1}. ${part.itemName}｜${garmentLabels[part.category]}·${layers[part.layer]}\n   颜色：${colors.join("；")}。\n   版型：${part.silhouette}；材质：${part.material}；长短：${part.length}。\n   穿法与位置：${part.wearingMethod}。`;
  });
  const text = [
    `请生成一张“${definition.name}”的写实全身穿搭照片，用于日常穿衣参考。只拍一位成年模特和一套确定的穿搭，优先准确呈现衣物与颜色关系，其次保证人物完整，再处理背景与氛围。`,
    "【人物与使用场景】",
    `适用人群：${definition.audience.label}；穿着场景：${definition.scenario.label}；服装厚度：${weightLabels[definition.weight]}。呈现自然真实的成年人形体、肤质和整洁仪容，姿态适合普通人照着穿。`,
    "【人物气质】",
    promptModelProfiles[settings.beautyProfile].text,
    ...(settings.modelNotes.trim() ? [`人物补充：${settings.modelNotes.trim()}`] : []),
    "【固定服装清单：每一件都必须对应】",
    ...garmentLines,
    "逐件保留上述颜色、版型、长度和穿法。颜色紧贴所指定的衣物，不能把上衣色移到裤子、把鞋色移到包上。内搭、外层和配饰的相对位置遵守清单；外套按规定开合，腰线、领口、袖口和下摆关系清楚。未指定图案的衣物使用纯色面料，除清单外保持造型简洁。",
    "【穿搭意图】",
    `目的：${definition.purpose}\n重点：${definition.tip}`,
    "【完整人物构图】",
    "单张竖幅，画面比例2:3，建议输出1024×1536。人物居中，占画面高度约85%；头顶、完整发型、双手、衣摆、双脚和鞋底均留在画面内。头顶与鞋底外分别留出约5%至8%的空间。左右留白足以容纳手臂、衣袖及清单中的包；人物自然站在地面上。采用全身远景构图，保留真实人体比例与垂直建筑线条。",
    "【姿态与衣物可读性】",
    promptPoses[settings.pose].text,
    "手指、手腕、关节和鞋的结构自然且数量正确。手臂与包的位置不遮住主要衣物、腰线和配色区域；如清单含包，按其规定的手提或肩背方式摆放。服装保留合身的活动余量与自然褶皱。",
    "【背景、光线与镜头】",
    promptBackgrounds[settings.background].text,
    "使用大面积柔和中性光从前侧照亮模特，阴影侧保留衣物细节。白平衡中性，亮部不过曝，深色面料仍有层次。呈现全画幅50mm左右标准镜头的自然透视，机位约在人物胸部高度，镜头保持水平，衣物从上到下清晰可辨；背景稍弱化但不模糊服装轮廓。",
    "【颜色与真实材质】",
    "颜色名称与衣物绑定是主要依据，十六进制色值只帮助表达接近的色相，不要求皮肤、头发或环境使用衣物色。保持主色、辅助色和点缀色的原有位置，避免强烈偏色光污染服装。针织有细密织纹，梭织保留合理垂感，皮革与金属按实际材料反光；肤质自然，布料不是塑料表面。",
    ...(settings.useReference
      ? [
          "【参考图人物一致性】",
          "我会同时附上模特参考图。只沿用参考人物的面部特征、发型、肤色和自然体态；衣服、颜色与穿法以本次清单为准，场景和姿态按以上要求。参考图中的文字、品牌与其他人物不带入成图。若未收到参考图，请先提醒我补充参考图。",
        ]
      : []),
    ...(settings.extra.trim() ? ["【本次补充要求】", settings.extra.trim()] : []),
    "【最终画面】",
    "交付一张独立照片，不做拼图、前后对比或多人物排版。画面保持干净，无日期、标题、文字、品牌标志、水印或边框；不使用其他衣物或背景色代替清单中的配色。先检查头顶至鞋底完整、逐件衣物与颜色一致、内外层关系正确，再输出图片。",
  ].join("\n\n");
  return { text, missingColors: [...new Set(missing)] };
}

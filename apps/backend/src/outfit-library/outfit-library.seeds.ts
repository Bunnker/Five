import type { components } from "@five/api-contract";
import { INITIAL_OUTFIT_AUDIENCE } from "./outfit-library.rules";

import type { OutfitLibraryService } from "./outfit-library.service";
import type { LibraryWriteContext, OutfitTemplateDefinition } from "./outfit-library.types";

type Part = components["schemas"]["OutfitTemplatePart"];
const springAutumn = [3, 4, 5, 9, 10, 11];
const springSummer = [3, 4, 5, 6, 7, 8, 9];
const autumnWinter = [9, 10, 11, 12, 1, 2];

function part(
  partId: string,
  itemName: string,
  category: Part["category"],
  colorRole: Part["colorRole"],
  silhouette: string,
  material: string,
  length: string,
  wearingMethod: string,
  layer?: Part["layer"],
): Part {
  return {
    partId,
    itemName,
    category,
    colorRole,
    silhouette,
    material,
    length,
    wearingMethod,
    layer:
      layer ??
      (["shoes", "bag", "accessory"].includes(category)
        ? "accessory"
        : category === "outerwear"
          ? "outer"
          : "standalone"),
  };
}
const shoes = (name = "平底鞋", role: Part["colorRole"] = "accent") =>
  part(
    "shoes",
    name,
    "shoes",
    role,
    "日常合脚款",
    "常见鞋面材质",
    "常规鞋口",
    "与裤脚或裙摆自然衔接",
  );
const bag = () =>
  part(
    "bag",
    "日常手提包",
    "bag",
    "accent",
    "简洁中型",
    "无明显标识的常见材质",
    "手提长度",
    "手提或自然垂在身体一侧",
  );
const top = (name: string, shape: string, material: string, length: string, method: string) =>
  part("top", name, "top", "primary", shape, material, length, method, "base");
const bottom = (name: string, shape: string, material: string, length: string, method: string) =>
  part("bottom", name, "bottom", "secondary", shape, material, length, method);
const outer = (name: string, shape: string, material: string, length: string, method: string) =>
  part("outer", name, "outerwear", "primary", shape, material, length, method);
const dress = (name: string, shape: string, material: string, length: string, method: string) =>
  part("onepiece", name, "dress", "primary", shape, material, length, method);

function seed(
  code: string,
  name: string,
  parts: Part[],
  months: number[],
  theme: string,
  purpose: string,
  tip: string,
  commute = false,
  weight: OutfitTemplateDefinition["weight"] = "medium",
) {
  const definition: OutfitTemplateDefinition = {
    name,
    familyId: code,
    parts,
    applicableMonths: months,
    weight,
    scenario: commute ? { code: "commute", label: "通勤" } : { code: "daily", label: "日常" },
    audience: { ...INITIAL_OUTFIT_AUDIENCE },
    themeCodes: [theme],
    purpose,
    tip,
    formulaKinds: ["mono", "dual", "triple"],
    alternatives: [
      { replaceCategory: "shoes", description: "可以选择同色、相近形状且适合步行的平底鞋。" },
    ],
  };
  return { code, definition };
}

export const OUTFIT_SEED_VERSION = "v1";
export const OUTFIT_TEMPLATE_SEEDS = [
  seed(
    "shirt_straight",
    "衬衫与直筒裤",
    [
      top("日常衬衫", "微宽松", "棉质", "及髋", "前侧衣摆半塞"),
      bottom("直筒长裤", "直筒", "挺括织物", "及踝", "裤腿自然直落"),
      shoes("乐福鞋"),
    ],
    springAutumn,
    "commute",
    "省心的日常通勤",
    "衣摆略收，保持裤腿的直线条。",
    true,
  ),
  seed(
    "loose_shirt_wide",
    "宽松衬衫与高腰阔腿裤",
    [
      top("宽松衬衫", "宽松直身", "轻薄棉质", "及髋", "衣摆自然垂落"),
      bottom("高腰阔腿裤", "宽直阔腿", "有垂感的织物", "及踝", "裤腰保留活动量"),
      shoes(),
    ],
    springSummer,
    "relaxed_waist",
    "腰腹穿着更宽松",
    "上衣自然垂落，裤腰选择舒适留量。",
    false,
    "light",
  ),
  seed(
    "short_shirt_bermuda",
    "短袖衬衫与百慕大短裤",
    [
      top("短袖衬衫", "宽松", "透气棉麻", "及髋", "袖口留量"),
      bottom("百慕大短裤", "宽直", "棉质", "膝上", "裤腿留量"),
      shoes("平底凉鞋"),
    ],
    [5, 6, 7, 8, 9],
    "summer_outing",
    "炎热天气里的轻松出行",
    "袖口与裤腿均留出活动空间。",
    false,
    "light",
  ),
  seed(
    "tee_straight_denim",
    "棉质 T 恤与直筒牛仔裤",
    [
      top("棉质 T 恤", "合体不紧贴", "棉质", "及髋", "自然垂落或半塞"),
      bottom("直筒牛仔裤", "直筒", "牛仔", "及踝", "裤脚不堆叠"),
      shoes("运动鞋"),
    ],
    springSummer,
    "easy_daily",
    "容易照着穿的日常组合",
    "裤脚落在鞋口附近，减少堆叠。",
  ),
  seed(
    "long_tee_tapered",
    "长款 T 恤与锥形裤",
    [
      top("长款 T 恤", "宽松 A 形", "棉质", "覆盖臀部", "衣摆自然放下"),
      bottom("锥形长裤", "上宽下收", "柔软织物", "九分", "露出完整鞋口"),
      shoes("帆布鞋"),
    ],
    springAutumn,
    "relaxed_waist",
    "轻松自在的休闲穿法",
    "宽松上衣搭配略收的裤脚。",
  ),
  seed(
    "striped_top_plain",
    "同色条纹上衣与纯色长裤",
    [
      top("同色条纹上衣", "微宽松", "同色细条纹棉织物", "及髋", "清楚展示条纹与衣摆"),
      bottom("纯色长裤", "直筒", "纯色织物", "及踝", "裤脚平整"),
      shoes(),
    ],
    springAutumn,
    "texture",
    "用纹理丰富简单配色",
    "条纹保持在已选颜色范围，其他单品用纯色。",
  ),
  seed(
    "knit_a_skirt",
    "薄针织衫与 A 字半裙",
    [
      top("薄针织衫", "合体留量", "细针织", "腰下", "衣摆轻收"),
      bottom("A 字半裙", "A 字", "有垂感的织物", "小腿中部", "裙腰平整"),
      shoes(),
    ],
    springAutumn,
    "soft_commute",
    "柔和的通勤搭配",
    "上衣衣摆与裙腰衔接清楚。",
    true,
  ),
  seed(
    "cardigan_inner_trousers",
    "针织开衫与内搭长裤",
    [
      outer("针织开衫", "微宽松", "薄针织", "及髋", "敞开穿着"),
      part("inner", "简洁内搭", "top", "secondary", "合体", "棉质", "腰下", "自然平整", "base"),
      bottom("直筒长裤", "直筒", "柔软织物", "及踝", "保持裤线"),
      shoes(),
    ],
    springAutumn,
    "layering",
    "适合温差的日常叠穿",
    "开衫敞开，内搭颜色清楚可见。",
  ),
  seed(
    "vest_shirt_wide",
    "针织背心与衬衫阔腿裤",
    [
      outer("针织背心", "直身", "针织", "腰下", "套在衬衫外"),
      part(
        "shirt",
        "长袖衬衫",
        "top",
        "secondary",
        "微宽松",
        "棉质",
        "及髋",
        "露出领口与袖口",
        "base",
      ),
      bottom("阔腿裤", "垂直阔腿", "垂感织物", "及踝", "裤腿自然垂落"),
      shoes("乐福鞋"),
    ],
    springAutumn,
    "layering",
    "清楚又不复杂的层次",
    "衬衫领口、袖口少量露出。",
    true,
  ),
  seed(
    "blazer_tee_straight",
    "西装外套与 T 恤直筒裤",
    [
      outer("休闲西装外套", "微宽松", "挺括织物", "及髋", "敞开穿着"),
      part(
        "inner",
        "简洁 T 恤",
        "top",
        "secondary",
        "合体",
        "棉质",
        "腰下",
        "衣摆收进裤腰",
        "base",
      ),
      bottom("直筒裤", "直筒", "挺括织物", "及踝", "保持直线条"),
      shoes("乐福鞋"),
    ],
    springAutumn,
    "commute",
    "利落的日常通勤",
    "外套敞开，内搭与裤腰衔接平整。",
    true,
  ),
  seed(
    "short_jacket_highwaist",
    "短外套与高腰长裤",
    [
      outer("短外套", "直身", "棉质织物", "腰下", "敞开穿着"),
      part("inner", "简洁内搭", "top", "primary", "合体", "棉质", "腰下", "收进裤腰", "base"),
      bottom("高腰长裤", "直筒", "垂感织物", "及踝", "腰头不紧绷"),
      shoes("乐福鞋"),
    ],
    springAutumn,
    "proportion",
    "让上下长度关系更清楚",
    "外套长度与裤腰形成清楚衔接。",
    true,
  ),
  seed(
    "trench_shirt_trousers",
    "风衣与衬衫长裤",
    [
      outer("日常风衣", "直身", "挺括织物", "膝下", "敞开并展示内搭"),
      part("inner", "衬衫", "top", "secondary", "合体留量", "棉质", "及髋", "衣摆收进裤腰", "base"),
      bottom("直筒长裤", "直筒", "织物", "及踝", "裤脚自然落下"),
      shoes(),
    ],
    springAutumn,
    "layering",
    "适合春秋通勤的外搭",
    "风衣打开时也能看清内部配色。",
    true,
  ),
  seed(
    "denim_jacket_longdress",
    "牛仔外套与长裙",
    [
      outer("牛仔外套", "微宽松", "牛仔", "腰下", "敞开穿着"),
      part(
        "onepiece",
        "简洁长裙",
        "dress",
        "secondary",
        "直身留量",
        "柔软织物",
        "小腿下部",
        "自然垂落",
      ),
      shoes("运动鞋"),
    ],
    springAutumn,
    "easy_daily",
    "方便步行的休闲组合",
    "短外套与长裙形成长度变化。",
  ),
  seed(
    "sweatshirt_straight",
    "宽松卫衣与直筒裤",
    [
      top("宽松卫衣", "宽松", "棉质卫衣面料", "及髋", "衣摆自然放下"),
      bottom("直筒裤", "直筒", "中等厚度织物", "及踝", "裤腿不过度堆叠"),
      shoes("运动鞋"),
    ],
    autumnWinter,
    "comfort",
    "轻松活动的休闲穿法",
    "上衣有留量，裤脚保持平整。",
    false,
    "warm",
  ),
  seed(
    "warm_knit_wide",
    "厚针织衫与阔腿裤",
    [
      top("厚针织衫", "微宽松", "厚针织", "及髋", "前侧轻收衣摆"),
      bottom("阔腿裤", "宽直", "中厚织物", "及踝", "裤脚与靴口衔接"),
      shoes("平底短靴"),
    ],
    autumnWinter,
    "winter_daily",
    "保暖且舒适的日常搭配",
    "衣摆轻收，裤脚避免拖地。",
    false,
    "warm",
  ),
  seed(
    "long_coat_knit",
    "长大衣与针织内搭长裤",
    [
      outer("长大衣", "直身", "毛呢类织物", "膝下", "敞开展示内搭"),
      part(
        "inner",
        "针织内搭",
        "top",
        "secondary",
        "合体留量",
        "细针织",
        "腰下",
        "衣摆平整",
        "base",
      ),
      bottom("直筒长裤", "直筒", "中厚织物", "及踝", "裤脚自然垂落"),
      shoes("平底短靴"),
    ],
    [11, 12, 1, 2, 3],
    "winter_commute",
    "冬季通勤的完整组合",
    "外套主色明确，内搭少量露出。",
    true,
    "warm",
  ),
  seed(
    "shirt_dress_flat",
    "衬衫裙与平底鞋",
    [
      dress("衬衫裙", "直身留量", "棉质", "小腿中部", "不系紧腰带"),
      shoes("平底鞋", "secondary"),
      bag(),
    ],
    springSummer,
    "onepiece",
    "方便整套搭配的日常选择",
    "裙身保留活动空间，用鞋包完成配色。",
    false,
    "light",
  ),
  seed(
    "loose_dress_cardigan",
    "宽松连衣裙与薄开衫",
    [
      dress("宽松连衣裙", "宽松 A 字", "轻薄织物", "小腿中部", "自然垂落"),
      part(
        "outer",
        "薄开衫",
        "outerwear",
        "secondary",
        "直身",
        "薄针织",
        "腰下",
        "敞开穿着",
        "outer",
      ),
      shoes(),
    ],
    springSummer,
    "relaxed_waist",
    "轻松的裙装叠穿",
    "开衫长度略短于裙身，保留清楚层次。",
    false,
    "light",
  ),
  seed(
    "overalls_shirt",
    "背带裤与衬衫",
    [
      dress("背带裤", "宽直", "棉质或牛仔织物", "及踝", "肩带自然平整"),
      part("inner", "衬衫", "top", "secondary", "微宽松", "棉质", "及髋", "穿在背带裤内", "base"),
      shoes(),
    ],
    springAutumn,
    "onepiece",
    "清楚区分内搭与连身服装",
    "内搭颜色从领口与袖子露出。",
  ),
  seed(
    "jumpsuit_light_jacket",
    "连体裤与薄外套",
    [
      dress("日常连体裤", "直身留量", "轻薄织物", "及踝", "腰部不紧绷"),
      part(
        "outer",
        "薄外套",
        "outerwear",
        "secondary",
        "微宽松",
        "轻薄织物",
        "腰下",
        "敞开穿着",
        "outer",
      ),
      shoes("平底凉鞋"),
    ],
    springSummer,
    "outing",
    "少费心思的整套出行穿法",
    "保持连身线条，外搭敞开。",
    false,
    "light",
  ),
] as const;

export async function initializeOutfitTemplates(
  library: OutfitLibraryService,
  context: (key: string) => LibraryWriteContext,
): Promise<{ initialized: number; conflicts: string[] }> {
  const conflicts: string[] = [];
  let initialized = 0;
  for (const seed of OUTFIT_TEMPLATE_SEEDS) {
    const key = `outfit-seed:${seed.code}:${OUTFIT_SEED_VERSION}`;
    const created = await library.createTemplate(
      { definition: seed.definition, reason: "初始化已确认的基础搭配模板" },
      context(`${key}:create`),
    );
    if (created.kind !== "ok" || created.etag === null) {
      conflicts.push(seed.definition.name);
      continue;
    }
    const frozen = await library.freezeTemplate(
      created.value.templateId,
      { enabled: true, reason: "启用基础搭配模板版本" },
      { ...context(`${key}:freeze`), ifMatch: created.etag },
    );
    if (frozen.kind !== "ok") conflicts.push(seed.definition.name);
    else initialized += 1;
  }
  return { initialized, conflicts };
}

// Pure display copy shared by the native mini-program and browser adaptation.
export type TierGuide = { summary: string; advice: string };
export function tierGuidance(
  tier: { tierCode: string; colors: readonly { name: string }[] },
  firstColor: string,
  isToday: boolean,
): TierGuide {
  const colors = tier.colors;
  const c1 = colors[0]?.name || "这组颜色";
  const c2 = colors[1]?.name;
  const example = c2 ? `${c1}或${c2}` : c1;
  const top = firstColor || "首选色";
  const copy: Record<string, TierGuide> = {
    da_ji: {
      summary: "出门先看这组颜色，挑一件当上衣或外套正合适。",
      advice: `今天出门想讨个好彩头，先挑件${example}的衣服穿上身。无论是上班还是见朋友，单穿一件或搭个包都很合适。`,
    },
    ci_ji: {
      summary: "适合日常上班的备选，单穿或搭着首选色都行。",
      advice: `衣柜里有${example}可以直接拿出来穿，上班见人很稳妥。如果想更有层次，拿它当主色，再搭一件${top}单品就挺好。`,
    },
    ping: {
      summary: "平时出门穿它很省事，想更有亮点就加个首选色单品。",
      advice: `要是今天正好想穿${example}，直接穿出门完全没问题。如果觉得全身同色略显平常，系条${top}的小丝巾或拎个包就很好看。`,
    },
    jiao_cha: {
      summary: "今天尽量别穿一整身，具体搭法可展开看看。",
      advice: `已经穿了或想穿这组颜色，可以用今天的大吉色点缀，比如${top}的丝巾、包或耳饰，选一件就好。`,
    },
    bu_li: {
      summary: "选衣服先看前几档；已经穿了或想穿，可看看搭法。",
      advice: `已经穿了或想穿这组颜色，可以用今天的大吉色点缀，比如${top}的丝巾、包或耳饰，选一件就好。`,
    },
  };
  const guide = copy[tier.tierCode] ?? {
    summary: "可作日常搭配参考。",
    advice: "结合现有衣服选择适合自己的搭配。",
  };
  const dateWord = isToday ? "今天" : "这天";
  return {
    summary: guide.summary.split("今天").join(dateWord),
    advice: guide.advice.split("今天").join(dateWord),
  };
}

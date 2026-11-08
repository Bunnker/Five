/** 原创练习脚本；时长由代码控制，语音与文字使用同一份内容。 */
const GUIDED_THEMES = [
  {
    id: "work-rest",
    title: "工作减压",
    description: "暂时放下任务，给紧绷的自己一点空隙。",
    emotion: "workPressure",
    scene: "singing-bowl",
    visual: "ink-mountain",
    steps: [
      {
        title: "先坐稳",
        text: "找一个舒服的位置。感受双脚与地面、身体与椅子的接触。此刻，不必处理所有事情。",
        seconds: 30,
      },
      {
        title: "松开肩膀",
        text: "留意肩膀和下颌。如果愿意，让它们松一点。保持自然呼吸，不用把气吸得很深。",
        seconds: 30,
      },
      {
        title: "让任务等一等",
        text: "想到待办时，轻轻告诉自己：我知道它在。先把注意力放回身体，再给自己几次自然呼吸。",
        seconds: 30,
      },
      {
        title: "带一点余地回去",
        text: "看看身边的颜色和光线。接下来，只挑一件小事去做。你可以慢一点，也可以再休息一会儿。",
        seconds: 30,
      },
    ],
  },
  {
    id: "emotion-space",
    title: "情绪缓冲",
    description: "不急着赶走感受，先让自己有个落脚处。",
    emotion: "anxiety",
    scene: "rain",
    visual: "rain-leaf",
    steps: [
      {
        title: "看看周围",
        text: "睁着眼睛也可以。找一处让你觉得安稳的地方，留意眼前的颜色、形状和脚下的支撑。",
        seconds: 30,
      },
      {
        title: "承认这一刻",
        text: "也许有难受，也许说不清。只在心里说一句：我现在有这样的感受。暂时不用解释，也不用立刻改变。",
        seconds: 30,
      },
      {
        title: "留出一点空间",
        text: "把注意力放到手心，感受温度和触碰。念头来了，就让它停留片刻，再轻轻回到手心。",
        seconds: 30,
      },
      {
        title: "照顾眼前的自己",
        text: "问问自己，现在需要什么。也许是一口水、一次休息，或和信任的人说句话。选一件现在能做的小事。",
        seconds: 30,
      },
    ],
  },
  {
    id: "evening-rest",
    title: "睡前安顿",
    description: "把今天暂时放好，让身体慢慢休息。",
    emotion: "insomnia",
    scene: "moonlight",
    visual: "moonlight",
    steps: [
      {
        title: "让身体被接住",
        text: "调整到舒服的姿势，留意身体被支撑的感觉。眼睛闭上或睁着都可以，不必要求自己马上睡着。",
        seconds: 30,
      },
      {
        title: "把今天放一旁",
        text: "今天没做完的事情，可以等到明天。若念头回来，只需认出它，然后感受此刻的枕头、衣物或床面。",
        seconds: 30,
      },
      {
        title: "让呼吸自然发生",
        text: "不用数拍，也不用屏住呼吸。让空气按舒服的节奏进出，留意身体随着呼吸轻轻起伏。",
        seconds: 30,
      },
      {
        title: "允许自己休息",
        text: "今天先到这里。即使还没有睡意，也可以安静地歇一会儿。等你愿意时，放下手机，让周围慢慢安静。",
        seconds: 30,
      },
    ],
  },
];
const WRITING_PASSAGES = [
  // 原文来自知识库 daodejing-guigen.md 与 daodejing-zhizu.md，描写时去标点。
  { id: "quiet", title: "归静", text: "致虚极守静笃", source: "《道德经》第十六章" },
  { id: "enough", title: "知止", text: "知足不辱知止不殆", source: "《道德经》第四十四章" },
  { id: "present", title: "此刻", text: "把心放回此刻", source: "几渡 · 原创心语" },
];

const EMOTION_VISUAL = {
  anxiety: "creek",
  sadness: "rain-leaf",
  loneliness: "lamp-light",
  workPressure: "ink-mountain",
  confusion: "mist-path",
  insomnia: "moonlight",
};
module.exports = { GUIDED_THEMES, WRITING_PASSAGES, EMOTION_VISUAL };

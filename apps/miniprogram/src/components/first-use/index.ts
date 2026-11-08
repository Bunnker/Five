import { onboardingCopy } from "./copy.generated";

/**
 * proposal/first-use/index.ts
 * Five 微信小程序 - 首页沉浸式四步新手引导组件
 *
 * 组件契约：
 * - properties:
 *     step: number (0..4)
 *     target: { left: number, top: number, width: number, height: number } (px，视口坐标)
 *     viewportHeight: number (默认 667)
 *     viewportWidth: number (默认 375)
 *     android: boolean (默认 false)
 *     capsuleStep: boolean (默认 false；由“添加到小程序”专用入口开启)
 * - events:
 *     next: (detail: { currentStep: number })
 *     previous: (detail: { currentStep: number })
 *     finish: (detail: { skipped: boolean })
 *
 * 约束：
 * - 纯展示与交互组件，不独立 wx.navigateTo，不读写本地存储
 * - 第4步（step=3）胶囊在原生导航栏，target.top 可能为负，不画错误聚焦框，顶部箭头指向真实省略号X
 */

interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface StepContent {
  stepIndex: number;
  badge: string;
  title: string;
  desc: string;
}

Component({
  properties: {
    step: {
      type: Number,
      value: 0,
      observer(newVal: number) {
        this.updateLayout(newVal, this.data.target);
      },
    },
    target: {
      type: null,
      value: { left: 0, top: 0, width: 0, height: 0 } as TargetRect,
      observer(newVal: TargetRect) {
        this.updateLayout(this.data.step, newVal);
      },
    },
    viewportHeight: {
      type: Number,
      value: 667,
    },
    viewportWidth: {
      type: Number,
      value: 375,
    },
    android: {
      type: Boolean,
      value: false,
    },
    capsuleStep: {
      type: Boolean,
      value: false,
    },
  },

  data: {
    // 步骤文本内容（中文自然，不浮夸、不作效果承诺）
    stepContents: onboardingCopy.steps as StepContent[],
    buttons: onboardingCopy.buttons,
    addition: onboardingCopy.addition,

    // 遮罩与聚焦洞布局样式
    isCapsuleStep: false,
    focusBoxStyle: "",
    topMaskStyle: "",
    bottomMaskStyle: "",
    leftMaskStyle: "",
    rightMaskStyle: "",

    // 提示卡片与指向箭头
    cardStyle: "",
    arrowStyle: "",
    arrowPlacement: "top", // 'top' (箭头在卡片上方指向上) 或 'bottom' (箭头在卡片下方指向下)

    // 胶囊步专用箭头
    capsuleArrowStyle: "",
  },

  observers: {
    "viewportHeight, viewportWidth"() {
      this.updateLayout(this.data.step, this.data.target);
    },
  },
  lifetimes: {
    attached() {
      this.updateLayout(this.data.step, this.data.target);
    },
  },

  methods: {
    /**
     * 根据当前 step 与 target 视口坐标动态计算遮罩和卡片位置
     */
    updateLayout(step: number, target: TargetRect) {
      const vh = this.data.viewportHeight || 667;
      const vw = this.data.viewportWidth || 375;
      const safeTarget = target || { left: 0, top: 0, width: 0, height: 0 };

      // 第4步（step === 3）或 target.top 负数（胶囊处于原生导航栏内）
      if ((this.data.capsuleStep && step === 3) || safeTarget.top < 0) {
        this.layoutCapsuleStep(safeTarget, vw);
        return;
      }

      // 步骤 0..2：视口内常规目标聚焦
      this.layoutStandardStep(safeTarget, vw, vh);
    },

    /**
     * 标准视口内聚焦计算（四块遮罩覆盖全屏，留出目标透明空洞）
     */
    layoutStandardStep(target: TargetRect, vw: number, vh: number) {
      const tTop = Math.max(0, target.top);
      const tLeft = Math.max(0, target.left);
      const tWidth = Math.max(0, Math.min(target.width, vw - tLeft));
      const tHeight = Math.max(0, Math.min(target.height, vh - tTop));
      const tRight = tLeft + tWidth;
      const tBottom = tTop + tHeight;

      // 1. 四块遮罩阻止误触，留出目标洞
      const topMaskStyle = `top: 0; left: 0; width: 100vw; height: ${tTop}px;`;
      const bottomMaskStyle = `top: ${tBottom}px; left: 0; width: 100vw; height: ${Math.max(0, vh - tBottom)}px;`;
      const leftMaskStyle = `top: ${tTop}px; left: 0; width: ${tLeft}px; height: ${tHeight}px;`;
      const rightMaskStyle = `top: ${tTop}px; left: ${tRight}px; width: ${Math.max(0, vw - tRight)}px; height: ${tHeight}px;`;

      // 聚焦边框（浅金色微光圆角框，透出被解释区域）
      const focusBoxStyle = `top: ${tTop - 4}px; left: ${tLeft - 4}px; width: ${tWidth + 8}px; height: ${tHeight + 8}px;`;

      // 2. 卡片与尖角箭头定位
      // 预估卡片高度约 180px，上下留白 14px
      const cardMargin = 16;
      const cardWidth = vw - cardMargin * 2;
      const targetCenterX = tLeft + tWidth / 2;
      // 箭头相对卡片左侧的位置（预留24px边界防脱节）
      const arrowLeftInCard = Math.min(Math.max(24, targetCenterX - cardMargin), cardWidth - 24);

      let arrowPlacement: string; // 箭头在卡片上边沿，指向卡片上方目标
      let cardStyle: string;
      let arrowStyle: string;

      // 判断目标下方是否有足够空间容纳卡片
      const spaceBelow = vh - tBottom;
      if (spaceBelow >= 260) {
        // 卡片置于目标下方
        const cardTop = tBottom + 12;
        cardStyle = `top: ${cardTop}px; left: ${cardMargin}px; width: ${cardWidth}px;`;
        arrowPlacement = "top";
        arrowStyle = `left: ${arrowLeftInCard}px; top: -8px;`;
      } else {
        // 卡片置于目标上方
        const cardBottom = vh - tTop + 12;
        cardStyle = `bottom: ${cardBottom}px; left: ${cardMargin}px; width: ${cardWidth}px;`;
        arrowPlacement = "bottom";
        arrowStyle = `left: ${arrowLeftInCard}px; bottom: -8px;`;
      }

      this.setData({
        isCapsuleStep: false,
        focusBoxStyle,
        topMaskStyle,
        bottomMaskStyle,
        leftMaskStyle,
        rightMaskStyle,
        cardStyle,
        arrowStyle,
        arrowPlacement,
        capsuleArrowStyle: "",
      });
    },

    /**
     * 胶囊步布局：不画错误负数聚焦框，全屏半透，页面顶部尖角指向上方原生胶囊省略号
     */
    layoutCapsuleStep(target: TargetRect, vw: number) {
      // 微信右上原生胶囊中，左侧三个点省略号中心约位于胶囊宽度左起 25%~30% 处
      let ellipsisX = vw - 72; // 默认 375px 视口下的安全 fallback
      if (target && target.width > 0) {
        ellipsisX = target.left + target.width * 0.25;
      }

      const cardMargin = 16;
      const cardWidth = vw - cardMargin * 2;

      // 顶部可见箭头：固定在页面可视区顶部（top: 6px），指向真实省略号
      const capsuleArrowStyle = `left: ${Math.round(ellipsisX)}px; top: 6px;`;

      // 引导卡片置于顶部箭头正下方（top: 24px）
      const cardStyle = `top: 24px; left: ${cardMargin}px; width: ${cardWidth}px;`;

      this.setData({
        isCapsuleStep: true,
        focusBoxStyle: "",
        topMaskStyle: "",
        bottomMaskStyle: "",
        leftMaskStyle: "",
        rightMaskStyle: "",
        cardStyle,
        arrowStyle: "",
        capsuleArrowStyle,
      });
    },

    /**
     * 用户点击「下一步」
     */
    onNext() {
      const { step } = this.data;
      if (step < 4) {
        this.triggerEvent("next", { currentStep: step });
      } else {
        this.triggerEvent("finish", { skipped: false });
      }
    },

    /**
     * 用户点击「上一步」
     */
    onPrevious() {
      const { step } = this.data;
      if (step > 0) {
        this.triggerEvent("previous", { currentStep: step });
      }
    },

    /**
     * 用户点击「跳过」
     */
    onSkip() {
      this.triggerEvent("finish", { skipped: true });
    },

    /**
     * 阻止遮罩层事件穿透
     */
    catchTouchMove() {
      // 阻止滚动穿透
      return;
    },
  },
});

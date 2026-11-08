import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

const root = dirname(fileURLToPath(import.meta.url));

function load<T>(
  relative: string,
  globals: Record<string, unknown> = {},
  replacements: Record<string, unknown> = {},
): T {
  const filename = resolve(root, relative);
  const nativeRequire = createRequire(filename);
  const module = { exports: {} };
  runInNewContext(
    readFileSync(filename, "utf8"),
    {
      module,
      exports: module.exports,
      require: (id: string) => replacements[id] ?? nativeRequire(id),
      console,
      Date,
      Math,
      ArrayBuffer,
      Uint8Array,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      ...globals,
    },
    { filename },
  );
  return module.exports as T;
}

type ComponentDefinition = {
  data: Record<string, unknown>;
  methods: Record<string, unknown>;
  pageLifetimes?: { hide?: () => void; show?: () => void };
};

function component<T>(
  relative: string,
  wx: Record<string, unknown>,
  replacements: Record<string, unknown> = {},
) {
  let definition: ComponentDefinition | undefined;
  load(
    relative,
    { wx, Component: (value: ComponentDefinition) => (definition = value) },
    replacements,
  );
  if (!definition) throw new Error("Expected native Component registration");
  const page = {
    ...definition.methods,
    data: structuredClone(definition.data),
    setData(patch: Record<string, unknown>, callback?: () => void) {
      Object.assign(this.data, patch);
      callback?.();
    },
  };
  return { page: page as T, definition };
}

afterEach(() => vi.useRealTimers());

function narratorHarness() {
  type AudioResponse = { statusCode: number; data: ArrayBuffer; header: object };
  const requests: { success(response: AudioResponse): void; fail(): void }[] = [];
  const events: Record<string, () => void> = {};
  const audio = {
    currentTime: 0,
    onPlay: (callback: () => void) => (events.play = callback),
    onEnded: (callback: () => void) => (events.ended = callback),
    onError: (callback: () => void) => (events.error = callback),
    onWaiting: (callback: () => void) => (events.waiting = callback),
    onTimeUpdate: (callback: () => void) => (events.time = callback),
    play: () => events.play(),
    pause: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
  };
  const error = vi.fn();
  const platform = {
    createInnerAudioContext: () => audio,
    getFileSystemManager: () => ({
      writeFile: (options: { success(): void }) => options.success(),
      unlink: vi.fn(),
    }),
    env: { USER_DATA_PATH: "/tmp/five-test" },
    request: (options: (typeof requests)[number]) => {
      requests.push(options);
      return { abort: vi.fn() };
    },
  };
  const narrator = load<{
    createNarrator(
      platform: object,
      baseUrl: string,
      callbacks: object,
    ): {
      append(segment: { text: string }): void;
      pause(): void;
      resume(): void;
      dispose(): void;
    };
  }>("lib/narrator.js").createNarrator(platform, "https://example.test", {
    started: vi.fn(),
    complete: vi.fn(),
    error,
  });
  return {
    audio,
    events,
    requests,
    narrator,
    error,
    ready(index: number) {
      requests[index].success({
        statusCode: 200,
        data: new ArrayBuffer(4),
        header: { "content-type": "audio/wav" },
      });
    },
  };
}

describe("疗愈分包与 Five 宿主集成", () => {
  it("结束旅程清除上下文，优先返回宿主栈，失败回疗愈页", () => {
    const state = { turn: { text: "本次倾诉" }, continueSay: true };
    const conversation = { clear: vi.fn() };
    const navigateBack = vi.fn();
    const reLaunch = vi.fn();
    const navigation = load<{ leave(): void }>(
      "lib/navigation.js",
      {
        wx: { navigateBack, reLaunch },
        getCurrentPages: () => [
          { route: "pages/today/index" },
          { route: "jido/pages/say/index" },
          { route: "jido/pages/response/index" },
        ],
      },
      { "./runtime": { state }, "./conversation": { conversation } },
    );
    navigation.leave();
    expect(state).toEqual({ turn: null, continueSay: false });
    expect(conversation.clear).toHaveBeenCalledOnce();
    expect(navigateBack).toHaveBeenCalledWith({ delta: 2, fail: expect.any(Function) });
    navigateBack.mock.calls[0][0].fail();
    expect(reLaunch).toHaveBeenCalledWith({ url: "/pages/today/index?section=healing" });
  });

  it("从练习返回原列表，直接打开练习时也有可用去向", () => {
    let pages = [
      { route: "pages/today/index" },
      { route: "jido/pages/practice/index" },
      { route: "jido/pages/breathe/index" },
    ];
    const navigateBack = vi.fn();
    const redirectTo = vi.fn();
    const navigation = load<{ backToPractice(): void }>("lib/navigation.js", {
      wx: { navigateBack, redirectTo },
      getCurrentPages: () => pages,
    });
    navigation.backToPractice();
    expect(navigateBack).toHaveBeenCalledWith({ delta: 1, fail: expect.any(Function) });
    pages = [{ route: "jido/pages/breathe/index" }];
    navigation.backToPractice();
    expect(redirectTo).toHaveBeenCalledWith({
      url: "/jido/pages/practice/index",
      fail: expect.any(Function),
    });
  });

  it("示例模式保留本地回应和练习，不调用 AI、录音或第三方字体", () => {
    const request = vi.fn();
    const connectSocket = vi.fn();
    const loadFontFace = vi.fn();
    const getRecorderManager = vi.fn();
    const wx = { request, connectSocket, loadFontFace, getRecorderManager };
    const runtime = {
      state: { turn: { text: "今天有一点疲惫", emotion: "workPressure" } },
      initialize() {},
    };
    const response = component<{
      onLoad(): void;
      data: { preview: boolean; complete: boolean; segments: unknown[] };
    }>("pages/response/index.js", wx, { "../../lib/runtime": runtime });
    response.page.onLoad();
    expect(response.page.data).toMatchObject({ preview: true, complete: true });
    expect(response.page.data.segments.length).toBeGreaterThan(0);
    const say = component<{ voice(): void }>("pages/say/index.js", wx);
    say.page.voice();
    const guided = component<{ onLoad(options: object): void }>("pages/guided/index.js", wx);
    guided.page.onLoad({});
    load<{ loadTypography(platform: object): void }>("lib/typography.js").loadTypography(wx);
    for (const call of [request, connectSocket, loadFontFace, getRecorderManager]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it("呼吸页隐藏时暂停计时与环境声，继续后不补算后台时间", () => {
    vi.useFakeTimers();
    const pause = vi.fn();
    const dispose = vi.fn();
    const breathe = component<{
      onLoad(): void;
      onUnload(): void;
      toggle(): void;
      toggleSound(): void;
      data: { running: boolean; elapsed: string; soundOn: boolean };
    }>(
      "pages/breathe/index.js",
      {},
      {
        "../../lib/runtime": { initialize() {} },
        "../../lib/soundscape": { createSoundscape: () => ({ start: vi.fn(), pause, dispose }) },
      },
    );
    breathe.page.onLoad();
    breathe.page.toggleSound();
    vi.advanceTimersByTime(4000);
    expect(breathe.page.data.elapsed).toBe("00:04");
    breathe.definition.pageLifetimes?.hide?.call(breathe.page);
    expect(breathe.page.data).toMatchObject({ running: false, soundOn: false });
    expect(pause).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(20000);
    expect(breathe.page.data.elapsed).toBe("00:04");
    breathe.page.toggle();
    vi.advanceTimersByTime(1000);
    expect(breathe.page.data.elapsed).toBe("00:05");
    breathe.page.onUnload();
    expect(dispose).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("倾诉入口卸载清除会话，抄写仅在主动保存后写入独立本机键", () => {
    const state = { turn: { text: "暂存内容" }, continueSay: true };
    const clear = vi.fn();
    const say = component<{ onUnload(): void }>(
      "pages/say/index.js",
      {},
      {
        "../../lib/runtime": { state },
        "../../lib/conversation": { conversation: { clear } },
      },
    );
    say.page.onUnload();
    expect(clear).toHaveBeenCalledOnce();
    expect(state).toEqual({ turn: null, continueSay: false });
    const getStorageSync = vi.fn(() => []);
    const setStorageSync = vi.fn();
    const ink = component<{
      save(): void;
      works: unknown[];
      data: { complete: boolean; saved: boolean; passage: { text: string; source: string } };
    }>("pages/ink/index.js", { getStorageSync, setStorageSync });
    ink.page.save();
    expect(setStorageSync).not.toHaveBeenCalled();
    ink.page.data.complete = true;
    ink.page.data.passage = { text: "静", source: "测试" };
    ink.page.works = [
      [
        [
          { x: 12, y: 20 },
          { x: 20, y: 22 },
        ],
      ],
    ];
    ink.page.save();
    ink.page.save();
    expect(setStorageSync).toHaveBeenCalledOnce();
    expect(setStorageSync).toHaveBeenCalledWith("jido.mini.inkworks.v1", [
      expect.objectContaining({ text: "静", strokes: ink.page.works }),
    ]);
    expect(ink.page.data.saved).toBe(true);
  });

  it("共享录音器空闲事件不会删除 Five 的录音文件，自身取消录音会清理", () => {
    type Event = (value: { tempFilePath?: string; data?: string }) => void;
    const recorderEvents: Record<string, Event> = {};
    const socketEvents: Record<string, Event> = {};
    const unlink = vi.fn();
    const recorder = {
      onStart: (f: Event) => (recorderEvents.start = f),
      onFrameRecorded: (f: Event) => (recorderEvents.frame = f),
      onStop: (f: Event) => (recorderEvents.stop = f),
      onError: (f: Event) => (recorderEvents.error = f),
      onInterruptionBegin: (f: Event) => (recorderEvents.interrupt = f),
      start: vi.fn(),
      stop: vi.fn(),
    };
    const socket = {
      onOpen: (f: Event) => (socketEvents.open = f),
      onMessage: (f: Event) => (socketEvents.message = f),
      onClose: (f: Event) => (socketEvents.close = f),
      onError: (f: Event) => (socketEvents.error = f),
      close: vi.fn(),
    };
    const platform = {
      getRecorderManager: () => recorder,
      getFileSystemManager: () => ({ unlink }),
      authorize: (options: { success(): void }) => options.success(),
      connectSocket: () => socket,
    };
    const voice = load<{
      createVoiceInput(platform: object): {
        start(url: string, callbacks: object): void;
        cancel(): void;
      };
    }>("lib/voice-input.js").createVoiceInput(platform);
    recorderEvents.stop({ tempFilePath: "five-recording.pcm" });
    expect(unlink).not.toHaveBeenCalled();
    voice.start("https://example.test", { state: vi.fn(), text: vi.fn(), error: vi.fn() });
    socketEvents.message({ data: JSON.stringify({ type: "ready" }) });
    voice.cancel();
    recorderEvents.stop({ tempFilePath: "jido-recording.pcm" });
    expect(unlink).toHaveBeenCalledOnce();
    expect(unlink).toHaveBeenCalledWith({
      filePath: "jido-recording.pcm",
      fail: expect.any(Function),
    });
    recorderEvents.stop({ tempFilePath: "later-five-recording.pcm" });
    expect(unlink).toHaveBeenCalledOnce();
  });

  it("朗读起播后无进度时回退文字，暂停与退出不会残留计时器", () => {
    vi.useFakeTimers();
    const harness = narratorHarness();
    harness.narrator.append({ text: "一段正在朗读的话" });
    harness.ready(0);
    vi.advanceTimersByTime(4000);
    harness.audio.currentTime = 4;
    harness.events.time();
    harness.narrator.pause();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20000);
    expect(harness.error).not.toHaveBeenCalled();
    harness.narrator.resume();
    vi.advanceTimersByTime(8000);
    expect(harness.error).toHaveBeenCalledOnce();
    harness.narrator.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(harness.audio.destroy).toHaveBeenCalledOnce();
  });

  it("下一段预取失败不会截断当前句，当前句播完才回退文字", () => {
    vi.useFakeTimers();
    const harness = narratorHarness();
    harness.narrator.append({ text: "这一句应当完整播放" });
    harness.ready(0);
    harness.narrator.append({ text: "下一句没有合成成功" });
    harness.requests[1].fail();
    expect(harness.error).not.toHaveBeenCalled();
    expect(harness.audio.stop).not.toHaveBeenCalled();
    harness.events.ended();
    expect(harness.error).toHaveBeenCalledOnce();
    harness.narrator.dispose();
  });
});

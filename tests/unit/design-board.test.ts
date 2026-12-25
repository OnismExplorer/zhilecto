import { describe, expect, it } from "vitest";
import { addNode, boardSchema, boardText, bounds, carried, changeEdge, connect, designText, duplicate, edgeLine, edgePath, EMPTY_BOARD, moveNodes, nodeAt, rectOf, remove, rename, resizeGroup, wrapText, type Board } from "@/lib/design-board";
import { defaultExplanation, repeatsBoard, isAnswered, openAnswerText, responseSchema, validateTypeData } from "@/lib/question-types";
import { typeDataFromCells, typeDataToCells } from "@/features/import-export/type-cells";
import { questionInput } from "@/lib/validation/schemas";

const SCREEN = { x: 0, y: 0, w: 760, h: 440 };

/** 客户端 → 订单服务 → 消息队列, with a cache nobody uses, a note and a group around the service. */
function sample(): Board {
  let b = EMPTY_BOARD;
  const ids: string[] = [];
  for (const kind of ["client", "service", "queue", "cache", "note"] as const) {
    const next = addNode(b, kind, SCREEN, ids.at(-1));
    b = next.board;
    ids.push(next.id);
  }
  b = rename(rename(b, ids[1], "订单服务"), ids[4], "峰值 1 万\nQPS");
  b = rename(connect(b, ids[0], ids[1])!.board, "n6", "HTTP");
  b = connect(b, ids[1], ids[2])!.board;
  const service = rectOf(b.nodes[1]);
  const g = addNode(b, "group", { ...service, x: service.x - 100, y: service.y - 40, w: service.w + 200, h: service.h + 80 });
  const around = moveNodes(g.board, new Set([g.id]), service.x - 16 - g.board.nodes[0].x, service.y - 32 - g.board.nodes[0].y);
  return resizeGroup(rename(around, g.id, "机房 A"), g.id, 200, 120);
}

describe("design board", () => {
  it("places new components side by side without overlap", () => {
    const b = sample();
    expect(boardSchema.safeParse(b).success).toBe(true);
    const rects = b.nodes.filter((n) => n.kind !== "group").map(rectOf);
    for (const [i, r] of rects.entries())
      for (const o of rects.slice(i + 1)) expect(r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y).toBe(true);
    // All of them on the screen; on a wide one the first two stand side by side, on a tall one below each other.
    expect(rects.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= SCREEN.w && r.y + r.h <= SCREEN.h)).toBe(true);
    expect(rects[1].x).toBeGreaterThan(rects[0].x + rects[0].w);
    const tall = { x: 0, y: 0, w: 390, h: 600 };
    const first = addNode(EMPTY_BOARD, "client", tall);
    const [top, below] = addNode(first.board, "service", tall, first.id).board.nodes.map(rectOf);
    expect(below).toMatchObject({ x: top.x });
    expect(below.y).toBeGreaterThan(top.y + top.h);
    // Clicked repeatedly with nothing selected, they still find free places.
    let crowd = EMPTY_BOARD;
    for (let i = 0; i < 30; i++) crowd = addNode(crowd, "service", SCREEN).board;
    expect(new Set(crowd.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(30);
  });

  it("connects components only, once per direction; through a queue it is asynchronous", () => {
    const b = sample();
    const [client, service, queue, , note] = b.nodes.filter((n) => n.kind !== "group");
    expect(connect(b, client.id, client.id)).toBeNull();
    expect(connect(b, client.id, note.id)).toBeNull();
    expect(connect(b, client.id, service.id)!.board).toBe(b);
    expect(b.edges.map((e) => !!e.async)).toEqual([false, true]);
    const back = connect(b, service.id, client.id)!.board;
    expect(back.edges).toHaveLength(3);
    // The two directions do not lie on top of each other.
    expect(edgeLine(back, back.edges[0])!.middle).not.toEqual(edgeLine(back, back.edges[2])!.middle);
    const turned = changeEdge(b, b.edges[1].id, { reverse: true });
    expect(turned.edges[1]).toMatchObject({ from: queue.id, to: service.id, async: true });
    expect(changeEdge(b, b.edges[1].id, { async: false }).edges[1]).not.toHaveProperty("async");
  });

  it("bends a connection around what stands in between", () => {
    const at = (id: string, x: number) => ({ id, kind: "service" as const, label: id, x, y: 0 });
    const b: Board = { nodes: [at("a", 0), at("b", 240), at("c", 480)], edges: [{ id: "e", from: "a", to: "c", label: "" }, { id: "f", from: "a", to: "b", label: "" }] };
    expect(edgeLine(b, b.edges[1])!.bend).toBeNull();
    const bent = edgeLine(b, b.edges[0])!;
    expect(bent.bend).not.toBeNull();
    expect(nodeAt(b, bent.middle)).toBeNull();
    expect(edgePath(bent)).toMatch(/^M[\d. -]+Q/);
  });

  it("removes a component with its connections, copies it without, and moves a group with its contents", () => {
    const b = sample();
    const service = b.nodes.find((n) => n.label === "订单服务")!;
    const group = b.nodes.find((n) => n.kind === "group")!;
    expect(remove(b, service.id).edges).toHaveLength(0);
    expect(duplicate(b, service.id)!.board.edges).toHaveLength(2);
    const ids = carried(b, group.id);
    expect([...ids].sort()).toEqual([group.id, service.id].sort());
    const next = moveNodes(b, ids, 80, 16);
    expect(next.nodes.find((n) => n.id === service.id)).toMatchObject({ x: service.x + 80, y: service.y + 16 });
    expect(nodeAt(b, { x: service.x + 5, y: service.y + 5 })?.id).toBe(service.id);
    expect(nodeAt(b, { x: 9000, y: 9000 })).toBeNull();
    const box = bounds(b, 0);
    expect(b.nodes.every((n) => rectOf(n).x >= box.x && rectOf(n).x + rectOf(n).w <= box.x + box.w)).toBe(true);
  });

  it("reads as text: components, groups, connections and notes", () => {
    expect(boardText(sample())).toBe(
      "组件：\n- 客户端\n- 订单服务（服务，在「机房 A」内）\n- 消息队列\n- 缓存（没有连线）\n\n连线：\n- 客户端 → 订单服务：HTTP\n- 订单服务 → 消息队列（异步）\n\n便签：\n- 峰值 1 万 QPS",
    );
    const twins = addNode(addNode(EMPTY_BOARD, "service", SCREEN).board, "service", SCREEN).board;
    expect(boardText(twins)).toContain("- 服务 1（没有连线）\n- 服务 2");
    expect(designText({ board: EMPTY_BOARD, text: " 先估算 " })).toBe("【说明】\n先估算");
  });

  it("wraps long names, and says so when they are cut", () => {
    expect(wrapText("用户订单服务", 4, 2)).toEqual(["用户订单", "服务"]);
    expect(wrapText("Order Service", 5, 2)).toEqual(["Order", "Service"]);
    const cut = wrapText("一二三四五六七八九十", 4, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1]).toMatch(/…$/);
  });

  it("refuses boards that do not hold together", () => {
    const b = sample();
    const bad = (x: unknown) => expect(boardSchema.safeParse(x).success).toBe(false);
    bad({ ...b, edges: [{ id: "e1", from: b.nodes[1].id, to: "gone", label: "" }] });
    bad({ ...b, edges: [{ id: "e1", from: b.nodes[1].id, to: b.nodes[1].id, label: "" }] });
    bad({ ...b, nodes: [...b.nodes, b.nodes[0]] });
    bad({ nodes: Array.from({ length: 61 }, (_, i) => ({ id: `a${i}`, kind: "service", label: "", x: 0, y: 0 })), edges: [] });
    bad({ nodes: [{ id: "a", kind: "service", label: "", x: 1e9, y: 0 }], edges: [] });
    bad({ nodes: [{ id: "a", kind: "script", label: "", x: 0, y: 0 }], edges: [] });
  });
});

describe("系统设计题", () => {
  const question = { type: "design" as const, prompt: "设计一个短链服务", keyPointsMd: "- 缓存热点短链\n- 发号器生成短码" };

  it("needs key points; the board and the explanation are optional", () => {
    const ok = questionInput.safeParse({ ...question, answerKey: { board: sample() } });
    expect(ok.success && ok.data.answerMd).toContain("订单服务 → 消息队列");
    const bare = questionInput.safeParse(question);
    expect(bare.success && bare.data).toMatchObject({ answerKey: { board: null }, answerMd: "对照核心要点逐条检查。" });
    const none = questionInput.safeParse({ ...question, keyPointsMd: "" });
    expect(none.success ? null : none.error.issues[0]).toMatchObject({ path: ["keyPointsMd"] });
    expect(validateTypeData("design", null, { board: EMPTY_BOARD })).toMatchObject({ answerKey: { board: null } });
    expect(validateTypeData("design", null, { board: { nodes: 1 } }).ok).toBe(false);
    expect(defaultExplanation("design", null, null)).toBe("");
    const key = { board: sample() };
    expect(repeatsBoard({ type: "design", answerKey: key, answerMd: defaultExplanation("design", null, key) })).toBe(true);
    expect(repeatsBoard({ type: "design", answerKey: key, answerMd: "先估算再画图" })).toBe(false);
  });

  it("an answer counts with a board or an explanation, and reads as both", () => {
    expect(isAnswered({ kind: "design", board: EMPTY_BOARD, text: " " })).toBe(false);
    expect(isAnswered({ kind: "design", board: EMPTY_BOARD, text: "说明" })).toBe(true);
    const answer = responseSchema.parse({ kind: "design", board: sample(), text: "写入走队列" });
    expect(isAnswered(answer)).toBe(true);
    expect(openAnswerText(answer)).toMatch(/^【架构图】\n组件：[\s\S]*【说明】\n写入走队列$/);
  });

  it("goes through the spreadsheet template and back", () => {
    const board = sample();
    const cells = typeDataToCells("design", null, { board });
    expect(typeDataFromCells("design", (c) => cells[c] ?? "")).toEqual({ options: null, answerKey: { board } });
    expect(typeDataFromCells("design", () => "")).toEqual({ options: null, answerKey: { board: null } });
    expect(typeDataFromCells("design", (c) => (c === "answer" ? "一张图" : ""))).toHaveProperty("error");
  });
});

"use client";

import { clsx } from "clsx";
import { Check, Coins, Eye, GlassWater, Leaf, Lock, Palette, Sparkle, Sprout, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/shell/user-avatar";
import { useOptionalUser } from "@/components/shell/user-context";
import { callAction } from "@/lib/result";
import { ShareCardCanvas } from "@/features/share/components/share-card";
import type { CardThemeName, WeeklyCard } from "@/features/share/types";
import { GlassFace } from "@/components/shell/today-glass";
import { Plant, type Stage } from "@/features/engagement/components/checkin-calendar";
import { REWARDS, type Reward, type WearKind } from "../catalog";
import { redeemAction, wearAction } from "../actions";

type Me = { name: string | null; email: string | null; url: string | null };

/** The signed-in person, as the avatar and the share card show them. */
function useMe(): Me {
  const user = useOptionalUser();
  return { name: user?.displayName ?? null, email: user?.email ?? null, url: user?.avatarUrl ?? null };
}

/** What the item looks like, small: a leaf for 休息卡, the card's colours, my avatar in the frame. */
function Thumb({ item, me }: { item: Reward; me: Me }) {
  if (item.kind === "rest_card")
    return (
      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-pine-soft text-jade">
        <Leaf className="size-7" fill="currentColor" fillOpacity={0.25} aria-hidden="true" />
      </span>
    );
  if (item.kind === "card_theme")
    return (
      <span className="flex size-14 shrink-0 items-center justify-center">
        <span
          className="relative flex h-14 w-11 items-end justify-center overflow-hidden rounded-xl p-1.5 shadow-soft"
          style={{ background: item.value === "dusk" ? "linear-gradient(160deg,#f8efe3 40%,#f2c48f)" : "linear-gradient(160deg,#18201c 40%,#2b4a3b)" }}
          aria-hidden="true"
        >
          <span className="text-2xs font-semibold" style={{ color: item.value === "dusk" ? "#9a4a1e" : "#9fdcbb" }}>
            38
          </span>
        </span>
      </span>
    );
  if (item.kind === "glass_skin")
    return (
      <span className="flex size-14 shrink-0 items-center justify-center">
        <GlassFace level={0.62} full={false} bloom={false} skin={item.value} size="48px" />
      </span>
    );
  if (item.kind === "plant_kind")
    return (
      <span className="flex size-14 shrink-0 items-end justify-center rounded-2xl bg-[linear-gradient(180deg,var(--surface-2),color-mix(in_oklab,var(--jade)_12%,var(--surface-2)))] pb-1">
        <Plant stage="bloom" kind={item.value} className="size-11" />
      </span>
    );
  return (
    <span className="flex size-14 shrink-0 items-center justify-center">
      <UserAvatar name={me.name} email={me.email} url={me.url} frame={item.value} className="size-10 text-sm" />
    </span>
  );
}

const KIND: Record<Reward["kind"], { label: string; icon: typeof Leaf }> = {
  rest_card: { label: "道具", icon: Leaf },
  card_theme: { label: "分享卡片主题", icon: Palette },
  avatar_frame: { label: "头像框", icon: Sparkle },
  glass_skin: { label: "时光杯", icon: GlassWater },
  plant_kind: { label: "日历植物", icon: Sprout },
};

/** A small label that never breaks across lines, however narrow its row. */
function Tag({ tone, children }: { tone: "pine" | "neutral"; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-2xs leading-none font-medium",
        tone === "pine" ? "bg-pine-soft text-pine" : "bg-wash-2 text-ink-3",
      )}
    >
      {children}
    </span>
  );
}

/** The price inside the buy button: a coin and the number, on a lighter pill. */
function Price({ value, onPrimary }: { value: number; onPrimary: boolean }) {
  return (
    <span
      className={clsx(
        "tabular -mr-1.5 inline-flex h-6 shrink-0 items-center whitespace-nowrap gap-1 rounded-full px-2 text-xs font-semibold",
        onPrimary
          ? "bg-[color-mix(in_oklab,var(--on-pine)_16%,transparent)] text-on-pine shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--on-pine)_14%,transparent)]"
          : "bg-wash-2 text-ink-3",
      )}
    >
      <Coins className={clsx("size-3.5", onPrimary ? "text-[color-mix(in_oklab,var(--sun)_70%,var(--on-pine))]" : "text-ink-3")} aria-hidden="true" />
      {value}
    </span>
  );
}

type ItemState = { owned: boolean; worn: boolean; affordable: boolean; busy: boolean };

/** The item's main action: buy it (or what is missing), put it on, or take it off. */
function MainAction({ item, state, balance, onRedeem, onWear }: { item: Reward; state: ItemState; balance: number; onRedeem: () => void; onWear: (on: boolean) => void }) {
  if (state.owned)
    return state.worn ? (
      <Button size="sm" loading={state.busy} onClick={() => onWear(false)}>
        {!state.busy && <Undo2 className="size-3.5" aria-hidden="true" />}
        取下
      </Button>
    ) : (
      <Button size="sm" variant="primary" loading={state.busy} onClick={() => onWear(true)}>
        {!state.busy && <Check className="size-3.5" aria-hidden="true" />}
        换上
      </Button>
    );
  if (!state.affordable)
    return (
      // A disabled button hears no pointer: the span around it carries the hint.
      <Tooltip content={`再攒 ${item.price - balance} 积分就能兑换：完成每日目标、连续学习、投稿被收录都能得积分。`} className="max-w-56">
        <span tabIndex={0} className="inline-flex rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-pine/40">
          <Button size="sm" disabled className="border-dashed bg-surface-2 text-ink-3 opacity-100! shadow-none!">
            <Lock className="size-3.5" aria-hidden="true" />
            还差 {item.price - balance}
          </Button>
        </span>
      </Tooltip>
    );
  return (
    <Button size="sm" variant="primary" loading={state.busy} onClick={onRedeem} className="pr-2.5">
      兑换
      <Price value={item.price} onPrimary />
    </Button>
  );
}

/** A made-up week, with my name on it, to show a card theme on. */
function sampleWeek(name: string, theme: CardThemeName): WeeklyCard {
  const d = new Date();
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) - 7);
  const key = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    kind: "weekly",
    theme,
    name,
    from: key(monday),
    to: key(sunday),
    days: [6, 9, 0, 12, 8, 15, 4],
    total: 54,
    activeDays: 6,
    familiar: 31,
    questions: 38,
    streak: 12,
    topics: [
      { name: "JavaScript", count: 18 },
      { name: "网络", count: 12 },
      { name: "React", count: 8 },
    ],
  };
}

function Side({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col items-center gap-2.5">
      {children}
      <figcaption className="flex">
        <Tag tone={highlight ? "pine" : "neutral"}>{label}</Tag>
      </figcaption>
    </figure>
  );
}

/** A mock of the top bar's corner, to see the frame at the size it is mostly seen. */
function BarCorner({ me, frame }: { me: Me; frame: string }) {
  return (
    <div className="flex w-full max-w-48 items-center gap-2 rounded-xl border border-line bg-surface-2 px-2.5 py-2" aria-hidden="true">
      <UserAvatar name={me.name} email={me.email} url={me.url} frame={frame} className="size-8 text-sm" />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block h-1.5 w-3/4 rounded-full bg-line-strong" />
        <span className="block h-1.5 w-1/2 rounded-full bg-line" />
      </span>
    </div>
  );
}

const DESCRIBE: Record<WearKind, string> = {
  card_theme: "分享周报、练习和考试成果时，卡片会是这个样子（示例数据）。",
  avatar_frame: "头像出现在顶栏、「我的」和账号设置里。",
  glass_skin: "手机底栏中间的「今日」之杯（电脑侧栏里是小杯），随一天的学习从半杯到灌满、开花。",
  plant_kind: "拾光日历里每天长出的植物：发芽、达标、开花。",
};

/** The glass at a few moments of a day: full and in bloom, and on the way there. */
function GlassRow({ skin }: { skin: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-2">
      <GlassFace level={1} full bloom skin={skin} size="84px" active />
      <div className="flex items-center gap-3">
        <GlassFace level={0.3} full={false} bloom={false} skin={skin} size="38px" />
        <GlassFace level={0.7} full={false} bloom={false} skin={skin} size="38px" />
      </div>
    </div>
  );
}

/** A little row of calendar days: sprout, grown, bloom. */
function PlantRow({ kind }: { kind: string }) {
  const stages: Stage[] = ["sprout", "grown", "bloom"];
  return (
    <div className="flex flex-col items-center gap-2 py-2">
      <Plant stage="bloom" kind={kind} className="size-24" />
      <div className="flex rounded-xl bg-surface px-1 py-1 shadow-[0_0_0_1px_var(--line)]">
        {stages.map((st) => (
          <Plant key={st} stage={st} kind={kind} className="size-9" />
        ))}
      </div>
    </div>
  );
}

/** 预览: what I would look like with it, beside what I look like now. */
function PreviewDialog({
  item,
  open,
  onClose,
  current,
  me,
  action,
}: {
  item: Reward;
  open: boolean;
  onClose: () => void;
  /** What is worn now in this item's slot ("" for nothing). */
  current: string;
  me: Me;
  action: ReactNode;
}) {
  const name = me.name || me.email?.split("@")[0] || "我";
  const value = item.value ?? "";
  // Wearing it already: compare with going without.
  const before = current === value ? "" : current;
  const beforeLabel = current === value ? "不使用" : current ? "现在" : "现在（未使用）";
  const cards = useMemo(
    () => (item.kind === "card_theme" ? { before: sampleWeek(name, before as CardThemeName), after: sampleWeek(name, value as CardThemeName) } : null),
    [item.kind, name, before, value],
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size={item.kind === "card_theme" ? "lg" : "md"}
      title={`预览「${item.name}」`}
      description={DESCRIBE[item.kind as WearKind]}
      footer={
        <>
          <Button onClick={onClose}>关闭</Button>
          {action}
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 rounded-2xl bg-wash-2/60 p-3 sm:gap-6 sm:p-6">
        {cards ? (
          <>
            <Side label={beforeLabel}>
              <ShareCardCanvas data={cards.before} url={null} className="h-auto w-full rounded-xl shadow-[0_0_0_1px_rgb(var(--shade)/0.06),var(--shadow-md)]" />
            </Side>
            <Side label={current === value ? "使用中" : "换上后"} highlight>
              <ShareCardCanvas data={cards.after} url={null} className="h-auto w-full rounded-xl shadow-[0_0_0_1px_rgb(var(--shade)/0.06),var(--shadow-md)]" />
            </Side>
          </>
        ) : item.kind === "glass_skin" ? (
          <>
            <Side label={beforeLabel}>
              <GlassRow skin={before} />
            </Side>
            <Side label={current === value ? "使用中" : "换上后"} highlight>
              <GlassRow skin={value} />
            </Side>
          </>
        ) : item.kind === "plant_kind" ? (
          <>
            <Side label={beforeLabel}>
              <PlantRow kind={before} />
            </Side>
            <Side label={current === value ? "使用中" : "换上后"} highlight>
              <PlantRow kind={value} />
            </Side>
          </>
        ) : (
          <>
            <Side label={beforeLabel}>
              <span className="flex size-28 items-center justify-center">
                <UserAvatar name={me.name} email={me.email} url={me.url} frame={before} className="size-20 text-2xl" />
              </span>
              <BarCorner me={me} frame={before} />
            </Side>
            <Side label={current === value ? "使用中" : "换上后"} highlight>
              <span className="flex size-28 items-center justify-center">
                <UserAvatar name={me.name} email={me.email} url={me.url} frame={value} className="size-20 text-2xl" />
              </span>
              <BarCorner me={me} frame={value} />
            </Side>
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * 收藏柜: what has been bought, each on its own lit shelf, to put on or take off at a tap. When
 * everything is collected the cabinet says so.
 */
function Showcase({ items, me, stateOf, action, complete }: { items: Reward[]; me: Me; stateOf: (r: Reward) => ItemState; action: (r: Reward) => ReactNode; complete: boolean }) {
  return (
    <section aria-labelledby="showcase-title" className="zl-showcase relative overflow-hidden rounded-card border border-line p-4 sm:p-5" data-tour="shop-showcase">
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id="showcase-title" className="font-semibold">
          收藏柜
        </h3>
        <span className="tabular text-xs text-ink-3">
          已收藏 {items.length} / {REWARDS.filter((r) => r.kind !== "rest_card").length}
        </span>
        {complete && (
          <span className="inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-sun-soft px-2 text-2xs font-medium text-[color-mix(in_oklab,var(--sun)_55%,var(--ink))]">
            ✦ 全部集齐
          </span>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 @xl/page:grid-cols-3 @4xl/page:grid-cols-4 @7xl/page:grid-cols-5">
        {items.map((item) => {
          const s = stateOf(item);
          return (
            <li key={item.id} className="zl-shelf-item flex flex-col items-center gap-2 text-center">
              <span className={clsx("zl-pedestal relative flex h-20 w-full items-end justify-center pb-2", s.worn && "zl-pedestal-lit")}>
                <Thumb item={item} me={me} />
              </span>
              <span className="flex min-w-0 max-w-full items-center gap-1.5">
                <span className="truncate text-sm font-medium">{item.name}</span>
                {s.worn && <span className="size-1.5 shrink-0 rounded-full bg-pine" aria-label="使用中" role="img" />}
              </span>
              <span className="text-2xs text-ink-3">{KIND[item.kind].label}</span>
              {action(item)}
            </li>
          );
        })}
      </ul>
      {complete && <p className="mt-5 text-xs leading-relaxed text-ink-3">商城里的装扮都收进柜子了。积分还能换休息卡，新装扮上架时会在这里出现。</p>}
    </section>
  );
}

/** 积分商城: buy with points; themes and frames not yet bought can be previewed, and once bought, worn (or taken off) here. */
export function Shop({ balance, unlocked, worn, restCards }: { balance: number; unlocked: string[]; worn: Record<WearKind, string>; restCards: number }) {
  const router = useRouter();
  const toast = useToast();
  const me = useMe();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  // The item stays set while the dialog closes, so its content does not vanish mid-animation.
  const [preview, setPreview] = useState<{ item: Reward; open: boolean } | null>(null);
  const run = (id: string, fn: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string) =>
    start(async () => {
      setBusy(id);
      const res = await fn();
      setBusy(null);
      if (!res.ok) return void toast({ tone: "error", title: res.message });
      toast({ tone: "success", title: done });
      router.refresh();
    });

  const stateOf = (item: Reward): ItemState => ({
    owned: item.kind !== "rest_card" && unlocked.includes(item.id),
    worn: item.kind !== "rest_card" && worn[item.kind] === item.value,
    affordable: balance >= item.price,
    busy: busy === item.id && pending,
  });
  const redeem = (item: Reward) => run(item.id, () => callAction(() => redeemAction(item.id)), `已兑换「${item.name}」`);
  const wear = (item: Reward, on: boolean) =>
    run(item.id, () => callAction(() => wearAction(item.kind as WearKind, on ? item.value! : "")), on ? `已换上「${item.name}」` : `已取下「${item.name}」`);
  const action = (item: Reward) => <MainAction item={item} state={stateOf(item)} balance={balance} onRedeem={() => redeem(item)} onWear={(on) => wear(item, on)} />;

  const owned = REWARDS.filter((r) => stateOf(r).owned);
  const forSale = REWARDS.filter((r) => !stateOf(r).owned);
  const complete = forSale.every((r) => r.kind === "rest_card");

  return (
    <>
      {owned.length > 0 && <Showcase items={owned} me={me} stateOf={stateOf} action={action} complete={complete} />}
      {owned.length > 0 && <h3 className="mt-8 mb-3 text-sm font-medium text-ink-3">{complete ? "道具" : "还可以兑换"}</h3>}
      <ul className="grid grid-cols-1 gap-3 @3xl/page:grid-cols-2 @7xl/page:grid-cols-3" data-tour="shop-list">
        {forSale.map((item) => {
          const s = stateOf(item);
          const Kind = KIND[item.kind];
          return (
            <li
              key={item.id}
              className={clsx(
                "zl-breathe flex flex-col gap-4 rounded-2xl border bg-surface p-4 shadow-[inset_0_1px_0_var(--edge-light),var(--shadow-sm)] sm:p-5",
                s.worn ? "border-pine/25" : "border-line",
              )}
            >
              <div className="flex items-start gap-4">
                <Thumb item={item} me={me} />
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <h3 className="min-w-0 truncate font-semibold">{item.name}</h3>
                    {s.worn ? (
                      <Tag tone="pine">
                        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                        使用中
                      </Tag>
                    ) : (
                      s.owned && <Tag tone="neutral">已拥有</Tag>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-3">{item.desc}</p>
                </div>
              </div>
              <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-3">
                  <Kind.icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.kind === "rest_card" ? `现有 ${restCards} 张` : Kind.label}</span>
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {/* Owned outfits are tried on for real (换上), so only those not yet bought have 预览. */}
                  {item.kind !== "rest_card" && !s.owned && (
                    <Button size="sm" onClick={() => setPreview({ item, open: true })} aria-label={`预览「${item.name}」`} className="px-2.5! sm:px-3.5!">
                      <Eye className="size-3.5" aria-hidden="true" />
                      <span className="max-[359px]:sr-only">预览</span>
                    </Button>
                  )}
                  {action(item)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {preview && (
        <PreviewDialog
          item={preview.item}
          open={preview.open}
          onClose={() => setPreview({ ...preview, open: false })}
          current={preview.item.kind === "rest_card" ? "" : worn[preview.item.kind]}
          me={me}
          action={action(preview.item)}
        />
      )}
    </>
  );
}

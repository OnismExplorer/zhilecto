"use client";

import { Board } from "@/components/board/board";
import { Textarea } from "@/components/ui/field";
import { EMPTY_BOARD, isEmptyBoard } from "@/lib/design-board";
import type { DesignResponse } from "@/lib/question-types";
import { LIMITS } from "@/lib/validation/limits";

/** The answer to a 系统设计题: the board, and what a picture cannot say. */
export function DesignInput({ value, onChange, idPrefix }: { value: DesignResponse; onChange: (r: DesignResponse) => void; idPrefix: string }) {
  return (
    <div className="space-y-3">
      <Board value={value.board} onChange={(board) => onChange({ ...value, board })} label="我的架构图" />
      <div>
        <label htmlFor={`${idPrefix}-design`} className="mb-1.5 block text-sm font-medium text-ink">
          设计说明
        </label>
        <Textarea
          id={`${idPrefix}-design`}
          rows={5}
          maxLength={LIMITS.answerMax}
          value={value.text}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          placeholder="估算数据量，讲清关键流程，再说说为什么这样取舍、哪里会先成为瓶颈"
          className="text-body"
        />
      </div>
    </div>
  );
}

/** The answer given, read-only. */
export function DesignAnswer({ value }: { value: DesignResponse }) {
  return (
    <div className="space-y-3">
      {!isEmptyBoard(value.board) && <Board value={value.board ?? EMPTY_BOARD} readOnly label="我的架构图" />}
      {value.text.trim() && <p className="text-body whitespace-pre-wrap text-ink-2">{value.text}</p>}
    </div>
  );
}

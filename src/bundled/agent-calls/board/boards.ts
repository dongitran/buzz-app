/** The boards of one call, as the messages in the thread of its card hold them:
 * which ones count, which one is shown, and whether a newer one is on its way. */
import {
  readBoard,
  type BoardPayload,
} from "../../../features/agent-calls/contracts";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { compareMessages } from "../../../features/relay/message-order";

export type CallBoard = BoardPayload &
  Readonly<{
    /** The message that carries this board; an edit keeps it. */
    id: string;
    /** What other apps show, for a kind that this version cannot draw. */
    text: string;
  }>;

/** All boards of this call by this agent, in the order of their `rev`; the last
 * one counts. Of two with the same `rev` the later one does. */
export function boardsOf(
  messages: readonly ChannelMessage[],
  call: string,
  agent: string,
): readonly CallBoard[] {
  return messages
    .flatMap((message) => {
      const board = readBoard(message);
      return board?.call === call && board.agent === agent
        ? [{ message, board }]
        : [];
    })
    .sort(
      (a, b) =>
        a.board.rev - b.board.rev || compareMessages(a.message, b.message),
    )
    .map(({ message, board }) => ({
      ...board,
      id: message.id,
      text: message.content,
    }));
}

/** What a person can go back to: every drawing, and the newest board even when
 * it is empty, because empty is what everybody else sees now. */
export function historyOf(boards: readonly CallBoard[]): readonly CallBoard[] {
  const newest = boards.at(-1);
  return boards.filter((board) => board.shown || board === newest);
}

/** The board that somebody holds, or the newest, with its neighbours. */
export function chooseBoard(
  history: readonly CallBoard[],
  held: string | null,
) {
  const found = held === null ? -1 : history.findIndex((b) => b.id === held);
  const index = found < 0 ? history.length - 1 : found;
  return {
    current: history[index],
    newest: history.at(-1),
    previous: index > 0 ? history[index - 1] : undefined,
    next: history[index + 1],
  };
}

/** Whether the agent has announced a board that the thread does not have yet. */
export const isOnItsWay = (
  boards: readonly CallBoard[],
  announced: Readonly<{ rev: number }> | undefined,
): boolean => !!announced && (boards.at(-1)?.rev ?? 0) < announced.rev;

/** What a board with nothing on it says. */
export const NOTHING = "Nothing on the board yet";

import { useAtomValue } from "@effect/atom-react";
import {
  EMPTY_V2_ITEM_SUPPORT,
  resolveV2ItemSupport,
  v2ItemSupportEqual,
  type V2ItemSupport,
} from "@t3tools/client-runtime/state/item-support";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  OrchestrationV2ProviderTurn,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { Atom } from "effect/reactivity";

import { environmentThreadDetails } from "./threads";

function supportKey(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
}): string {
  return JSON.stringify(input);
}

function parseSupportKey(key: string): {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
} {
  return JSON.parse(key) as {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly itemId: TurnItemId;
  };
}

const itemSupportAtomFamily = Atom.family((key: string) => {
  const target = parseSupportKey(key);
  const ref = scopeThreadRef(target.environmentId, target.threadId);
  let previous = EMPTY_V2_ITEM_SUPPORT;
  return Atom.make((get): V2ItemSupport => {
    const scoped = get(environmentThreadDetails.quietThreadAtom(ref));
    if (scoped === null) return EMPTY_V2_ITEM_SUPPORT;
    const next = resolveV2ItemSupport(scoped.projection, target.itemId);
    if (v2ItemSupportEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`web-v2-item-support:${key}`));
});

export function useV2ItemSupport(input: {
  readonly environmentId: EnvironmentId;
  readonly sourceThreadId: ThreadId;
  readonly sourceItemId: TurnItemId;
}): V2ItemSupport {
  return useAtomValue(
    itemSupportAtomFamily(
      supportKey({
        environmentId: input.environmentId,
        threadId: input.sourceThreadId,
        itemId: input.sourceItemId,
      }),
    ),
  );
}

const EMPTY_TURN_USAGE: ReadonlyArray<OrchestrationV2ProviderTurn> = [];

const turnUsageByRunAtomFamily = Atom.family((key: string) => {
  const { environmentId, threadId } = JSON.parse(key) as {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
  };
  const ref = scopeThreadRef(environmentId, threadId);
  let previousAttempts: ReturnType<typeof readAttempts> = undefined;
  let previousTurns: ReturnType<typeof readTurns> = undefined;
  let previous = new Map<RunId, Array<OrchestrationV2ProviderTurn>>();
  return Atom.make((get) => {
    const projection = get(environmentThreadDetails.quietThreadAtom(ref))?.projection;
    const attempts = readAttempts(projection);
    const turns = readTurns(projection);
    if (attempts === previousAttempts && turns === previousTurns) return previous;
    previousAttempts = attempts;
    previousTurns = turns;
    const runByAttempt = new Map(attempts?.map((attempt) => [attempt.id, attempt.runId]) ?? []);
    const next = new Map<RunId, Array<OrchestrationV2ProviderTurn>>();
    for (const turn of turns ?? []) {
      if (turn.runAttemptId === null || turn.turnTokenUsage?.aiCreditsNano === undefined) continue;
      const runId = runByAttempt.get(turn.runAttemptId);
      if (runId === undefined) continue;
      const runTurns = next.get(runId) ?? [];
      runTurns.push(turn);
      next.set(runId, runTurns);
    }
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`web-turn-usage-by-run:${key}`));
});

const readAttempts = (projection: ThreadStructure | undefined) => projection?.attempts;
const readTurns = (projection: ThreadStructure | undefined) => projection?.providerTurns;

const unplacedTurnUsageAtomFamily = Atom.family((key: string) => {
  const { environmentId, threadId, runId, excludeTurnId } = JSON.parse(key) as {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly excludeTurnId: ProviderTurnId | null;
  };
  let previous = EMPTY_TURN_USAGE;
  return Atom.make((get): ReadonlyArray<OrchestrationV2ProviderTurn> => {
    const turns = get(turnUsageByRunAtomFamily(JSON.stringify({ environmentId, threadId }))).get(
      runId,
    );
    const next = turns?.filter((turn) => turn.id !== excludeTurnId) ?? EMPTY_TURN_USAGE;
    if (previous.length === next.length && previous.every((turn, index) => turn === next[index])) {
      return previous;
    }
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`web-unplaced-turn-usage:${key}`));
});

export function useUnplacedTurnUsage(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly excludeTurnId: ProviderTurnId | null;
}): ReadonlyArray<OrchestrationV2ProviderTurn> {
  return useAtomValue(unplacedTurnUsageAtomFamily(JSON.stringify(input)));
}

// Answer handling for a pending question, ported from T3's client-runtime
// state/pendingUserInput.ts and web pendingUserInput.ts (derivePendingUserInputProgress).
// Those files are outside vendor/t3's import closure, so the few functions live here.
import type { PendingUserInput } from "~/session-logic";

export type Question = PendingUserInput["questions"][number];

export interface DraftAnswer {
  readonly selectedOptionValues?: ReadonlyArray<string>;
  readonly customAnswer?: string;
}

export type Answer = string | ReadonlyArray<string>;

const normalize = (value: string | undefined) => {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
};

// Provider option values stay exact; only options without a value match by label.
function resolveOptionValue(question: Question, value: string): string | null {
  if (question.options.some((option) => option.value === value)) return value;
  const label = value.trim();
  return label.length > 0 && question.options.some((option) => option.value === undefined && option.label.trim() === label) ? label : null;
}

function selectedValues(question: Question, values: ReadonlyArray<string> | undefined): ReadonlyArray<string> {
  return Array.from(new Set((values ?? []).map((v) => resolveOptionValue(question, v)).filter((v): v is string => v !== null)));
}

/** The answer to submit for one question, or null while it is unanswered. */
export function resolveAnswer(question: Question, draft: DraftAnswer | undefined): Answer | null {
  const custom =
    question.allowCustomAnswer === false ? null : question.initialAnswer !== undefined ? (draft?.customAnswer ?? null) : normalize(draft?.customAnswer);
  if (custom !== null && custom.length > 0) return custom;
  if (question.required === false && question.options.length === 0) return "";
  const selected = selectedValues(question, draft?.selectedOptionValues);
  if (question.multiSelect) return selected.length > 0 ? selected : custom;
  return selected[0] ?? custom;
}

/** Every question's answer keyed by question id, or null while any is unanswered. */
export function buildAnswers(questions: ReadonlyArray<Question>, drafts: Record<string, DraftAnswer>): Record<string, Answer> | null {
  const entries: Array<[string, Answer]> = [];
  for (const question of questions) {
    const answer = resolveAnswer(question, drafts[question.id]);
    if (answer === null) return null;
    entries.push([question.id, answer]);
  }
  return Object.fromEntries(entries);
}

export function setCustomAnswer(question: Question, draft: DraftAnswer | undefined, customAnswer: string): DraftAnswer {
  if (question.allowCustomAnswer === false) return draft ?? {};
  const keep = question.initialAnswer !== undefined || customAnswer.trim().length > 0 ? [] : selectedValues(question, draft?.selectedOptionValues);
  return { customAnswer, ...(keep.length > 0 ? { selectedOptionValues: keep } : {}) };
}

/** Toggles an offered option. An unknown option returns the same draft. */
export function toggleOption(question: Question, draft: DraftAnswer | undefined, optionValue: string): DraftAnswer {
  const value = resolveOptionValue(question, optionValue);
  if (value === null) return draft ?? {};
  if (!question.multiSelect) return { customAnswer: "", selectedOptionValues: [value] };
  const current = selectedValues(question, draft?.selectedOptionValues);
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return { customAnswer: "", ...(next.length > 0 ? { selectedOptionValues: next } : {}) };
}

/** Seeds questions that carry an initial answer, so it shows in the composer. */
export function seedDrafts(questions: ReadonlyArray<Question>): Record<string, DraftAnswer> {
  return Object.fromEntries(
    questions.flatMap((q) => (q.initialAnswer === undefined || q.allowCustomAnswer === false ? [] : [[q.id, { customAnswer: q.initialAnswer }] as const])),
  );
}

export function deriveProgress(questions: ReadonlyArray<Question>, drafts: Record<string, DraftAnswer>, questionIndex: number) {
  const index = questions.length === 0 ? 0 : Math.max(0, Math.min(questionIndex, questions.length - 1));
  const activeQuestion = questions[index] ?? null;
  const activeDraft = activeQuestion ? drafts[activeQuestion.id] : undefined;
  const resolvedAnswer = activeQuestion ? resolveAnswer(activeQuestion, activeDraft) : null;
  const customAnswer = activeQuestion?.allowCustomAnswer === false ? "" : (activeDraft?.customAnswer ?? "");
  return {
    questionIndex: index,
    activeQuestion,
    selectedOptionValues: activeQuestion ? selectedValues(activeQuestion, activeDraft?.selectedOptionValues) : [],
    customAnswer,
    isLastQuestion: questions.length === 0 || index >= questions.length - 1,
    isComplete: buildAnswers(questions, drafts) !== null,
    canAdvance: resolvedAnswer !== null,
  };
}

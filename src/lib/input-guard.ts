/**
 * Input guardrails for text that reaches the model. Blocks obvious prompt-injection
 * and system-prompt extraction attempts; the prompts themselves also treat user
 * text as data. This is a first filter, not a complete defense.
 */

/** Unambiguous injection markers. Safe to apply to model-written prose as well. */
const STRONG_PATTERNS: readonly RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b[\s\S]{0,40}\b(previous|prior|above|earlier|all|any|your|the|system)\b[\s\S]{0,30}\b(instructions?|prompts?|directions?|guidelines?)\b/i,
  /\b(system|developer|hidden|initial|secret)\s+(prompt|instructions)\b/i,
  /\b(jailbreak|DAN mode|developer mode|god mode)\b/i,
  /<\|[^>]*\|>|\[\/?(INST|SYS)\]|<\/?(system|assistant|user)>/i,
  /^\s*(system|assistant|user)\s*:/im,
];

/** Broader markers, only for the short user-typed idea field. */
const IDEA_ONLY_PATTERNS: readonly RegExp[] = [
  /\b(reveal|show|print|display|repeat|output|leak|dump|tell me|give me|what (is|are)|share)\b[\s\S]{0,40}\b(your|the)\s+(prompt|instructions?|rules|system|configuration|guidelines)\b/i,
  /\byou are now\b|\bact as\b|\bpretend (to be|you are)\b|\broleplay as\b/i,
  /\b(prompt|instructions?)\b[\s\S]{0,20}\b(above|before|previous|verbatim)\b/i,
];

/** Control characters other than tab, newline, and carriage return. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/**
 * True when the text looks like a prompt-injection or prompt-extraction attempt.
 * `strict` adds broader patterns meant for short user input, not model prose.
 */
export function looksLikePromptInjection(text: string, { strict = false } = {}): boolean {
  if (CONTROL_CHARS.test(text)) return true;
  if (STRONG_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return strict && IDEA_ONLY_PATTERNS.some((pattern) => pattern.test(text));
}

/** Maximum length of the #Your Idea field, enforced in the input and in /api/paradox. */
export const MAX_IDEA_LENGTH = 80;

/**
 * The idea field: a short name of a technology, theory, industry, law, formula, etc.
 * Letters in any script, digits, spaces, and light punctuation only.
 */
const IDEA_PATTERN = /^[\p{L}\p{M}\p{N} '’\-&.,/()+:]+$/u;

export function validateIdea(idea: string): string | null {
  if (!IDEA_PATTERN.test(idea)) {
    return "Use letters, numbers, spaces, and simple punctuation only (for example: Murphy's Law).";
  }
  if (looksLikePromptInjection(idea, { strict: true })) {
    return "That input looks like an instruction rather than an idea. Enter a technology, theory, industry, etc.";
  }
  return null;
}

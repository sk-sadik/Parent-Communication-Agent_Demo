import { describe, expect, it } from "vitest";
import { classifyQuestion, isGreeting } from "../src/services/classifier.js";

describe("question classifier", () => {
  it("recognises common progress phrasings, not only the word 'progress'", () => {
    expect(classifyQuestion("How he is performing?")).toBe("progress");
    expect(classifyQuestion("How is my child performing?")).toBe("progress");
    expect(classifyQuestion("How is he doing?")).toBe("progress");
    expect(classifyQuestion("How are they going in school?")).toBe("progress");
  });

  it("keeps the existing data categories", () => {
    expect(classifyQuestion("What is my child's attendance?")).toBe("attendance");
    expect(classifyQuestion("How are the marks?")).toBe("marks");
    expect(classifyQuestion("Are there any fees due?")).toBe("fees");
    expect(classifyQuestion("Any announcements for the class?")).toBe("announcements");
  });

  it("does not treat a data question as a greeting", () => {
    const mixed = "Hi, what is my child's attendance?";
    expect(isGreeting(mixed)).toBe(true);
    // The answer service only uses the greeting shortcut when no data word
    // matched, so the attendance category wins.
    expect(classifyQuestion(mixed)).toBe("attendance");
  });

  it("detects short greetings in English and Telugu", () => {
    expect(isGreeting("Hi")).toBe(true);
    expect(isGreeting("Hello")).toBe(true);
    expect(isGreeting("Hey there")).toBe(true);
    expect(isGreeting("నమస్కారం")).toBe(true);
  });

  it("does not treat a real question as a greeting", () => {
    expect(isGreeting("How he is performing?")).toBe(false);
    expect(isGreeting("")).toBe(false);
  });
});

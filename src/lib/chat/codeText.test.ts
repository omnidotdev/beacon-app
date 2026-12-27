import { describe, expect, it } from "bun:test";
import codeText from "./codeText";

const text = (value: string) => ({ type: "text", value });

describe("codeText", () => {
  it("reads highlighted code as it was written", () => {
    const keyword = { type: "element", children: [text("const")] };
    const code = { type: "element", children: [keyword, text(" a = 1;\n")] };
    expect(codeText({ type: "element", children: [code] })).toBe(
      "const a = 1;",
    );
  });

  it("is empty without a block", () => {
    expect(codeText(undefined)).toBe("");
  });
});

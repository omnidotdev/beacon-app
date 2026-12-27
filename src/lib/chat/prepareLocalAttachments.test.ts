import { describe, expect, it } from "bun:test";
import prepareLocalAttachments from "./prepareLocalAttachments";

const b64 = (text: string) => Buffer.from(text).toString("base64");

/** A 1x1 PNG with a text chunk naming its author */
const PNG_HEAD = "89504e470d0a1a0a0000000d4948445200000001000000010806000000";
const TEXT_CHUNK = Buffer.concat([
  Buffer.from("0000000b", "hex"),
  Buffer.from("tEXtAuthor\0Jane"),
  Buffer.from("00000000", "hex"),
]);
const png = Buffer.concat([
  Buffer.from(`${PNG_HEAD}1f15c489`, "hex"),
  TEXT_CHUNK,
  Buffer.from("0000000049454e44ae426082", "hex"),
]);

describe("attachments prepared on the device", () => {
  it("reads a text file the way the web app does", async () => {
    const prepared = await prepareLocalAttachments({
      images: [],
      files: [
        { mediaType: "text/markdown", data: b64("# Plan"), name: "plan.md" },
      ],
    });
    expect(prepared).toEqual({
      ok: true,
      attachments: {
        images: [],
        documents: [
          {
            name: "plan.md",
            kind: "Markdown",
            text: "# Plan",
            truncated: false,
          },
        ],
      },
    });
  });

  it("removes an image's metadata and claims no screening receipt", async () => {
    const prepared = await prepareLocalAttachments({
      images: [
        {
          mediaType: "image/png",
          data: png.toString("base64"),
          name: "me.png",
        },
      ],
      files: [],
    });
    if (!prepared.ok) throw new Error(prepared.error);
    const [image] = prepared.attachments.images;
    expect(Buffer.from(image.data, "base64").includes("Jane")).toBe(false);
    expect(prepared.attachments.receipt).toBeUndefined();
  });

  it("refuses a file it cannot read, saying why", async () => {
    const prepared = await prepareLocalAttachments({
      images: [],
      files: [{ mediaType: "text/html", data: b64("<p>hi"), name: "a.html" }],
    });
    expect(prepared).toMatchObject({ ok: false, code: "unsupported_file" });
  });
});

import { CopyButton } from "@omnidotdev/thornberry/clipboard";
import { type ComponentProps, memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import type { PluggableList } from "unified";
import codeText from "@/lib/chat/codeText";

const REMARK_PLUGINS: PluggableList = [remarkGfm];
const REHYPE_PLUGINS: PluggableList = [rehypeHighlight];

/** A block of code with a button that copies it */
function CodeBlock({
  node,
  children,
  ...rest
}: ComponentProps<NonNullable<Exclude<Components["pre"], string>>>) {
  return (
    <div className="relative">
      <pre {...rest}>{children}</pre>
      <div className="absolute top-1 right-1 flex">
        <CopyButton
          value={codeText(node)}
          label="Copy code"
          className="size-8 bg-surface-elevated text-muted-foreground"
        />
      </div>
    </div>
  );
}

const COMPONENTS: Components = { pre: CodeBlock };

function Markdown({ content }: { content: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={COMPONENTS}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default memo(Markdown);

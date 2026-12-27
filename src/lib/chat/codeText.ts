/** The parts of a parsed markdown node its text is read from */
interface TextNode {
  type: string;
  value?: unknown;
  children?: TextNode[];
}

const readText = ({ value, children }: TextNode): string =>
  typeof value === "string" ? value : (children ?? []).map(readText).join("");

/**
 * The code in a parsed code block, without its highlighting or the newline
 * markdown ends it with
 * @param node - The block, as react-markdown hands it to a component
 * @returns The code as it was written
 */
const codeText = (node: TextNode | undefined): string =>
  node ? readText(node).replace(/\n$/, "") : "";

export default codeText;

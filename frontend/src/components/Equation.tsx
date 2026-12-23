import katex from "katex";
import "katex/dist/katex.min.css";

export function Equation({ tex, block = false }: { tex: string; block?: boolean }) {
  const html = katex.renderToString(tex, {
    throwOnError: false,
    displayMode: block,
    output: "html",
  });
  if (block) {
    return <div className="blog-eq" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span className="blog-eq-inline" dangerouslySetInnerHTML={{ __html: html }} />;
}

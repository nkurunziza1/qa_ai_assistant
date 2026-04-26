import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const components: Components = {
  h1: ({ children }) => <h1 className="text-base font-semibold mt-3 mb-2 first:mt-0 text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="text-[0.95rem] font-semibold mt-3 mb-1.5 first:mt-0 text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="text-sm font-semibold mt-2 mb-1 first:mt-0 text-foreground">{children}</h3>,
  p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-4 mb-2 space-y-1">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-4 mb-2 space-y-1">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-accent/50 pl-3 my-2 text-muted-foreground">{children}</blockquote>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      className="text-accent underline decoration-accent/70 underline-offset-2 hover:text-foreground hover:decoration-foreground"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  hr: () => <hr className="my-3 border-border" />,
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-md bg-transparent p-2 text-[13px] leading-relaxed">{children}</pre>
  ),
  code: ({ className, children, ...props }) => {
    const inline = !className;
    if (inline) {
      return (
        <code className="rounded px-1 py-0.5 text-[0.85em] font-mono text-foreground/90" {...props}>
          {children}
        </code>
      );
    }
    return (
      <code className={`font-mono text-xs ${className ?? ""}`} {...props}>
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto rounded-md">
      <table className="w-full text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-transparent">{children}</thead>,
  th: ({ children }) => <th className="border-0 px-2 py-1.5 text-left font-semibold text-muted-foreground">{children}</th>,
  td: ({ children }) => <td className="border-0 px-2 py-1.5 align-top">{children}</td>,
};

export function ChatMarkdown({ content }: { content: string }) {
  return (
    <div className="chat-markdown text-[15px] leading-relaxed text-foreground/95 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

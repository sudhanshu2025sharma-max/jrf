import React from 'react';

interface Props {
  content: string;
  theme?: 'light' | 'dark';
}

function renderInline(text: string, isLight: boolean): React.ReactNode[] {
  // Split inline code `...`, bold **...**, italic *...*, and inline math $...$
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\$[^$]+\$|\*[^*]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
            isLight ? 'bg-slate-100 text-indigo-700 border border-slate-200' : 'bg-zinc-800 text-emerald-300'
          }`}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className={`font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
      const cleaned = tok
        .slice(1, -1)
        .replace(/\\times/g, '×')
        .replace(/\\div/g, '÷')
        .replace(/\\rightarrow/g, '→')
        .replace(/\\approx/g, '≈')
        .replace(/\\le/g, '≤')
        .replace(/\\ge/g, '≥');
      return (
        <span
          key={i}
          className={`rounded px-1.5 py-0.5 font-mono text-[11.5px] font-semibold ${
            isLight ? 'bg-indigo-50 text-indigo-800' : 'bg-indigo-500/15 text-indigo-200'
          }`}
        >
          {cleaned}
        </span>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={i} className="italic">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

export const MarkdownView: React.FC<Props> = ({ content, theme = 'light' }) => {
  const isLight = theme === 'light';
  const lines = content.split(/\r?\n/);

  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listOrdered = false;

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const Tag = listOrdered ? 'ol' : 'ul';
    blocks.push(
      <Tag
        key={keyPrefix}
        className={`${listOrdered ? 'list-decimal' : 'list-disc'} pl-5 space-y-1.5 text-xs sm:text-[13px] leading-relaxed ${
          isLight ? 'text-slate-700' : 'text-zinc-300'
        }`}
      >
        {listItems.map((it, idx) => (
          <li key={idx}>{renderInline(it, isLight)}</li>
        ))}
      </Tag>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`fl-${idx}`);
      return;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushList(`hr-${idx}`);
      blocks.push(<hr key={`hr-${idx}`} className={isLight ? 'border-slate-200 my-2' : 'border-zinc-800 my-2'} />);
      return;
    }

    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      flushList(`h-${idx}`);
      const level = hMatch[1].length;
      const text = hMatch[2];
      blocks.push(
        <div
          key={`h-${idx}`}
          className={`font-bold tracking-tight ${
            level <= 3
              ? `text-sm sm:text-[15px] pt-1 ${isLight ? 'text-indigo-900' : 'text-indigo-300'}`
              : `text-xs sm:text-sm pt-0.5 ${isLight ? 'text-slate-900' : 'text-white'}`
          }`}
        >
          {renderInline(text, isLight)}
        </div>
      );
      return;
    }

    if (line.startsWith('>')) {
      flushList(`q-${idx}`);
      const quoteText = line.replace(/^>\s*/, '');
      blocks.push(
        <div
          key={`q-${idx}`}
          className={`rounded-xl border-l-4 px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed ${
            isLight
              ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950'
              : 'border-emerald-500 bg-emerald-500/10 text-emerald-100'
          }`}
        >
          {renderInline(quoteText, isLight)}
        </div>
      );
      return;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listOrdered && listItems.length > 0) flushList(`sw-${idx}`);
      listOrdered = false;
      listItems.push(ulMatch[1]);
      return;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (!listOrdered && listItems.length > 0) flushList(`sw-${idx}`);
      listOrdered = true;
      listItems.push(olMatch[1]);
      return;
    }

    flushList(`p-${idx}`);
    blocks.push(
      <p key={`p-${idx}`} className={`text-xs sm:text-[13px] leading-relaxed ${isLight ? 'text-slate-700' : 'text-zinc-200'}`}>
        {renderInline(line, isLight)}
      </p>
    );
  });

  flushList('end');

  return <div className="space-y-2.5">{blocks}</div>;
};

import React from 'react';
import { Link } from 'react-router-dom';

export default function ToolCard({ tool, showEnginePill = false }) {
  return (
    <Link
      to={`/tool/${tool.id}`}
      className="group bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] hover:bg-desk-dim/40 p-6 flex flex-col justify-between gap-5 transition-colors"
    >
      <div>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-mono text-xs text-signal font-bold uppercase tracking-wider truncate">
              {tool.footerTag || tool.badge}
            </span>
            <h3 className="font-serif text-2xl text-ink group-hover:text-signal transition-colors leading-tight">
              {tool.name}
            </h3>
          </div>
          <span
            className="material-symbols-outlined text-ink-muted group-hover:text-signal text-[22px] shrink-0 transition-colors"
            aria-hidden="true"
          >
            {tool.icon}
          </span>
        </div>

        <p className="font-sans text-sm text-ink-muted leading-relaxed">
          {tool.description}
        </p>
      </div>

      <div className="flex items-center justify-between pt-3 border-t border-rule font-mono text-xs gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-ink-muted uppercase">{tool.badge}</span>
        </div>
        <span className="text-sage font-bold inline-flex items-center gap-1 group-hover:text-signal transition-colors shrink-0">
          <span>OPEN</span>
          <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
        </span>
      </div>
    </Link>
  );
}

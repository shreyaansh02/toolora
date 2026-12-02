import React from 'react';
import { Link } from 'react-router-dom';

const ACCENT_STYLES = {
  primary: {
    iconBox: 'bg-surface-container-low text-primary group-hover:bg-primary group-hover:text-on-primary',
    titleHover: 'group-hover:text-primary',
    arrow: 'text-primary',
  },
  secondary: {
    iconBox:
      'bg-surface-container-low text-secondary group-hover:bg-secondary group-hover:text-on-secondary',
    titleHover: 'group-hover:text-secondary',
    arrow: 'text-secondary',
  },
  'primary-container': {
    iconBox:
      'bg-surface-container-low text-primary-container group-hover:bg-primary-container group-hover:text-on-primary',
    titleHover: 'group-hover:text-primary-container',
    arrow: 'text-primary-container',
  },
  tertiary: {
    iconBox:
      'bg-surface-container-low text-tertiary group-hover:bg-tertiary group-hover:text-on-tertiary',
    titleHover: 'group-hover:text-tertiary',
    arrow: 'text-tertiary',
  },
  neutral: {
    iconBox:
      'bg-surface-container-low text-on-surface group-hover:bg-on-surface group-hover:text-surface',
    titleHover: 'group-hover:text-primary',
    arrow: 'text-primary',
  },
};

export default function ToolCard({ tool, showEnginePill = false }) {
  const styles = ACCENT_STYLES[tool.accent] || ACCENT_STYLES.primary;

  return (
    <Link
      to={`/tool/${tool.id}`}
      className="group p-5 rounded-2xl bg-surface-container-lowest shadow-sm hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden"
    >
      <div>
        <div className="flex items-center justify-between mb-3 gap-2">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors shrink-0 ${styles.iconBox}`}
          >
            <span className="material-symbols-outlined text-[22px]">{tool.icon}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            {showEnginePill && (
              <span
                className={`px-2 py-0.5 rounded-full font-label-sm text-label-sm ${
                  tool.engine === 'local'
                    ? 'bg-tertiary-fixed/60 text-on-tertiary-fixed font-medium'
                    : 'bg-surface-container text-on-surface-variant'
                }`}
              >
                {tool.engine === 'local' ? 'In-Browser' : 'Server'}
              </span>
            )}
            <span
              className={`px-2 py-0.5 rounded-full font-label-sm text-label-sm ${
                tool.badgeVariant === 'primary'
                  ? 'bg-surface-container-high text-primary font-semibold'
                  : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {tool.badge}
            </span>
          </div>
        </div>
        <h3
          className={`font-body-lg text-body-lg font-semibold text-on-surface transition-colors ${styles.titleHover}`}
        >
          {tool.name}
        </h3>
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-1.5 leading-relaxed">
          {tool.description}
        </p>
      </div>
      <div className="pt-4 flex items-center justify-between text-on-surface-variant font-label-sm text-label-sm">
        <span className="font-mono">{tool.footerTag}</span>
        <span
          className={`material-symbols-outlined text-[16px] ${styles.arrow} opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all`}
        >
          arrow_forward
        </span>
      </div>
    </Link>
  );
}

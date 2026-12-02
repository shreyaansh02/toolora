import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { getToolById } from '../data/toolsCatalog';
import ToolWorkspace from '../components/ToolWorkspace';
import MediaToolWorkspace, { MEDIA_TOOL_IDS } from '../components/MediaToolWorkspace';

export default function ToolPage() {
  const { toolId } = useParams();
  const tool = getToolById(toolId);

  if (!tool) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-24 text-center">
        <div className="w-14 h-14 rounded-2xl bg-surface-container text-primary flex items-center justify-center mx-auto mb-4">
          <span className="material-symbols-outlined text-[28px]">search_off</span>
        </div>
        <h1 className="font-headline-lg font-bold text-on-surface mb-2">Utility Not Found</h1>
        <p className="font-body-md text-on-surface-variant mb-6">
          No tool matches "{toolId}". Browse our full directory to launch any supported engine.
        </p>
        <Link
          to="/all-tools-directory"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium transition-colors"
        >
          <span>Browse All Tools</span>
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
        </Link>
      </div>
    );
  }

  const effectiveId = tool.aliasOf || tool.id;
  if (MEDIA_TOOL_IDS.has(effectiveId)) {
    return <MediaToolWorkspace tool={tool} />;
  }

  return <ToolWorkspace tool={tool} />;
}

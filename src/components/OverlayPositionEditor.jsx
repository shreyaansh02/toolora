import React, { useEffect, useRef, useState } from 'react';

const QUICK_SNAPS = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'center', label: 'Center' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

export default function OverlayPositionEditor({
  baseType, // 'pdf' | 'image'
  baseImageUrl,
  pdfPages = [],
  loadingPdfPages = false,
  overlayImage,
  position,
  xPercent,
  yPercent,
  scalePercent,
  opacity,
  onChangePosition, // ({ position, xPercent, yPercent })
  onChangeScale, // (newScale)
  onCreateDrawnSignature, // (File) => Promise<void>
  onRequestUploadOverlay, // () => void
}) {
  const stageRef = useRef(null);
  const overlayRef = useRef(null);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [interaction, setInteraction] = useState(null); // { mode: 'drag'|'resize', startX, startY, startLeftPct, startTopPct, startScale }
  const [showSignPad, setShowSignPad] = useState(false);
  const [penColor, setPenColor] = useState('#141413');
  const [hasStroke, setHasStroke] = useState(false);

  const signCanvasRef = useRef(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    setActivePageIdx(0);
  }, [pdfPages.length, baseImageUrl]);

  const currentPage = baseType === 'pdf' ? pdfPages[activePageIdx] || pdfPages[0] : null;
  const previewSrc = baseType === 'pdf' ? (currentPage?.dataUrl || currentPage?.thumbnailUrl) : baseImageUrl;

  // Compute displayed (left%, top%) when using a preset position so preview matches backend
  const getDisplayedCoords = () => {
    if (position === 'custom') {
      return { left: xPercent, top: yPercent };
    }
    const stageRect = stageRef.current?.getBoundingClientRect();
    const ovRect = overlayRef.current?.getBoundingClientRect();
    const wPct = scalePercent;
    const hPct =
      stageRect && ovRect && stageRect.height > 0
        ? (ovRect.height / stageRect.height) * 100
        : Math.min(35, scalePercent * 0.5);
    const marginPct = 5;

    const [vert, horiz] =
      position === 'center'
        ? ['center', 'center']
        : position.split('-');

    const left =
      horiz === 'left'
        ? marginPct
        : horiz === 'center'
        ? Math.max(0, (100 - wPct) / 2)
        : Math.max(0, 100 - wPct - marginPct);
    const top =
      vert === 'top'
        ? marginPct
        : vert === 'center'
        ? Math.max(0, (100 - hPct) / 2)
        : Math.max(0, 100 - hPct - marginPct);

    return { left, top };
  };

  const { left: dispLeft, top: dispTop } = getDisplayedCoords();

  const handleOverlayPointerDown = (e, mode) => {
    if (!stageRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    const current = getDisplayedCoords();
    setInteraction({
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startLeftPct: current.left,
      startTopPct: current.top,
      startScale: scalePercent,
    });
  };

  const handlePointerMove = (e) => {
    if (!interaction || !stageRef.current) return;
    const stageRect = stageRef.current.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) return;

    const dxPct = ((e.clientX - interaction.startX) / stageRect.width) * 100;
    const dyPct = ((e.clientY - interaction.startY) / stageRect.height) * 100;

    if (interaction.mode === 'drag') {
      const ovRect = overlayRef.current?.getBoundingClientRect();
      const ovWPct = ovRect ? (ovRect.width / stageRect.width) * 100 : scalePercent;
      const ovHPct = ovRect ? (ovRect.height / stageRect.height) * 100 : 12;

      const nextX = Math.max(0, Math.min(100 - ovWPct, interaction.startLeftPct + dxPct));
      const nextY = Math.max(0, Math.min(100 - ovHPct, interaction.startTopPct + dyPct));

      onChangePosition({
        position: 'custom',
        xPercent: Number(nextX.toFixed(2)),
        yPercent: Number(nextY.toFixed(2)),
      });
    } else if (interaction.mode === 'resize') {
      const nextScale = Math.max(5, Math.min(85, Math.round(interaction.startScale + dxPct)));
      onChangeScale(nextScale);
      if (position !== 'custom') {
        onChangePosition({
          position: 'custom',
          xPercent: Number(interaction.startLeftPct.toFixed(2)),
          yPercent: Number(interaction.startTopPct.toFixed(2)),
        });
      }
    }
  };

  const handlePointerUp = () => {
    if (interaction) setInteraction(null);
  };

  // Signature pad drawing handlers
  const getCanvasPoint = (e) => {
    const canvas = signCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const startDrawing = (e) => {
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
    setHasStroke(true);
  };

  const moveDrawing = (e) => {
    if (!drawingRef.current || !signCanvasRef.current) return;
    const ctx = signCanvasRef.current.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const endDrawing = () => {
    drawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = signCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const saveDrawnSignature = async () => {
    const canvas = signCanvasRef.current;
    if (!canvas || !hasStroke) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `signature-${Date.now()}.png`, { type: 'image/png' });
      await onCreateDrawnSignature(file);
      setShowSignPad(false);
    }, 'image/png');
  };

  return (
    <div className="bg-paper border-2 border-ink shadow-[6px_6px_0px_#141413] p-5 space-y-4">
      {/* Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-rule">
        <div>
          <span className="font-mono text-xs text-signal font-bold tracking-wider">
            VISUAL PLACEMENT EDITOR
          </span>
          <h3 className="font-serif text-2xl text-ink leading-tight">
            Drag &amp; resize your signature or stamp
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSignPad((v) => !v)}
            className={`px-3 py-1.5 border border-ink font-mono text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              showSignPad
                ? 'bg-signal text-on-signal'
                : 'bg-desk hover:bg-desk-dim text-ink'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]">draw</span>
            <span>{showSignPad ? 'CLOSE PAD' : 'DRAW SIGNATURE'}</span>
          </button>

          {baseType === 'pdf' && pdfPages.length > 1 && (
            <div className="inline-flex items-center gap-1 border border-ink bg-desk px-1.5 py-1">
              <button
                type="button"
                disabled={activePageIdx <= 0}
                onClick={() => setActivePageIdx((i) => Math.max(0, i - 1))}
                className="w-6 h-6 flex items-center justify-center hover:bg-paper disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <span className="material-symbols-outlined text-[15px]">chevron_left</span>
              </button>
              <span className="font-mono text-xs px-1.5 tabular-nums">
                PAGE {activePageIdx + 1} / {pdfPages.length}
              </span>
              <button
                type="button"
                disabled={activePageIdx >= pdfPages.length - 1}
                onClick={() => setActivePageIdx((i) => Math.min(pdfPages.length - 1, i + 1))}
                className="w-6 h-6 flex items-center justify-center hover:bg-paper disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <span className="material-symbols-outlined text-[15px]">chevron_right</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline Draw Signature Pad */}
      {showSignPad && (
        <div className="p-4 bg-desk border-2 border-ink space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold text-ink">
              DRAW YOUR SIGNATURE BELOW (TRANSPARENT PNG)
            </span>
            <div className="flex items-center gap-2">
              {[
                { color: '#141413', label: 'Ink Black' },
                { color: '#1d4ed8', label: 'Blue Ink' },
                { color: '#b83700', label: 'Stamp Red' },
              ].map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => setPenColor(c.color)}
                  title={c.label}
                  className={`w-6 h-6 rounded-full border-2 cursor-pointer ${
                    penColor === c.color ? 'border-ink scale-110' : 'border-rule'
                  }`}
                  style={{ backgroundColor: c.color }}
                />
              ))}
            </div>
          </div>
          <canvas
            ref={signCanvasRef}
            width={640}
            height={180}
            onPointerDown={startDrawing}
            onPointerMove={moveDrawing}
            onPointerUp={endDrawing}
            onPointerCancel={endDrawing}
            className="w-full h-36 bg-paper border border-ink cursor-crosshair touch-none"
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={clearSignature}
              className="px-3 py-1.5 bg-paper hover:bg-desk-dim border border-ink font-mono text-xs text-ink cursor-pointer"
            >
              CLEAR
            </button>
            <button
              type="button"
              disabled={!hasStroke}
              onClick={saveDrawnSignature}
              className="px-4 py-1.5 bg-signal hover:bg-signal-hover disabled:opacity-50 text-on-signal border border-ink font-sans text-xs font-semibold cursor-pointer"
            >
              Attach Signature to Document
            </button>
          </div>
        </div>
      )}

      {/* Interactive Document Canvas */}
      <div className="bg-desk border border-ink/40 p-4 flex flex-col items-center justify-center min-h-[340px]">
        {loadingPdfPages && !previewSrc ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-[28px] text-signal animate-spin">
              progress_activity
            </span>
            <p className="font-mono text-xs text-ink-muted">RENDERING DOCUMENT PREVIEW…</p>
          </div>
        ) : previewSrc ? (
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative inline-block max-w-full select-none border-2 border-ink bg-paper shadow-[4px_4px_0px_#141413] overflow-hidden"
          >
            <img
              src={previewSrc}
              alt="Document preview"
              draggable={false}
              className="block max-h-[540px] w-auto max-w-full object-contain pointer-events-none select-none"
            />

            {/* Draggable & Resizable Overlay */}
            {overlayImage?.previewUrl ? (
              <div
                ref={overlayRef}
                onPointerDown={(e) => handleOverlayPointerDown(e, 'drag')}
                style={{
                  left: `${dispLeft}%`,
                  top: `${dispTop}%`,
                  width: `${scalePercent}%`,
                  opacity: opacity / 100,
                }}
                className={`absolute touch-none select-none border-2 border-dashed ${
                  interaction
                    ? 'border-signal bg-signal/10 cursor-grabbing'
                    : 'border-signal/90 hover:bg-signal/5 cursor-grab'
                }`}
              >
                <img
                  src={overlayImage.previewUrl}
                  alt={overlayImage.name || 'Overlay'}
                  draggable={false}
                  className="block w-full h-auto pointer-events-none select-none"
                />

                {/* Top drag pill */}
                <span className="pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 bg-ink text-on-signal font-mono text-[9px] whitespace-nowrap">
                  DRAG TO MOVE
                </span>

                {/* Bottom-Right Resize Handle */}
                <button
                  type="button"
                  onPointerDown={(e) => handleOverlayPointerDown(e, 'resize')}
                  aria-label="Drag to resize overlay"
                  title="Drag to resize"
                  className="absolute -right-2 -bottom-2 w-4 h-4 bg-signal border-2 border-paper shadow cursor-nwse-resize"
                />
              </div>
            ) : (
              <div className="absolute inset-0 bg-ink/5 flex items-center justify-center p-4 pointer-events-none">
                <div className="pointer-events-auto bg-paper/95 border-2 border-ink shadow-[4px_4px_0px_#141413] px-4 py-3 text-center space-y-2">
                  <p className="font-sans text-xs font-semibold text-ink">
                    Add a signature, logo, or stamp to place it here
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSignPad(true)}
                      className="px-3 py-1.5 bg-signal text-on-signal border border-ink font-mono text-[11px] cursor-pointer"
                    >
                      DRAW SIGNATURE
                    </button>
                    <button
                      type="button"
                      onClick={onRequestUploadOverlay}
                      className="px-3 py-1.5 bg-desk hover:bg-desk-dim text-ink border border-ink font-mono text-[11px] cursor-pointer"
                    >
                      UPLOAD IMAGE
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="font-mono text-xs text-ink-muted py-12">
            UPLOAD A PDF OR IMAGE ABOVE TO OPEN THE VISUAL EDITOR
          </p>
        )}
      </div>

      {/* Live Coordinates & Quick Snap Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="font-mono text-[11px] text-ink-muted tabular-nums">
          MODE: <span className="text-signal font-bold uppercase">{position}</span> · X:{' '}
          <span className="text-ink font-bold">{dispLeft.toFixed(1)}%</span> · Y:{' '}
          <span className="text-ink font-bold">{dispTop.toFixed(1)}%</span> · WIDTH:{' '}
          <span className="text-ink font-bold">{scalePercent}%</span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {QUICK_SNAPS.map((snap) => (
            <button
              key={snap.id}
              type="button"
              onClick={() =>
                onChangePosition({
                  position: snap.id,
                  xPercent,
                  yPercent,
                })
              }
              className={`px-2 py-1 border font-mono text-[10px] cursor-pointer transition-colors ${
                position === snap.id
                  ? 'bg-signal text-on-signal border-ink'
                  : 'bg-desk hover:bg-desk-dim text-ink border-rule hover:border-ink'
              }`}
            >
              {snap.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

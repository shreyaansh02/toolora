import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { computeSha256, formatBytes } from '../engines/fileUtils';

export default function SecurityPrivacyPage() {
  const [hashSample, setHashSample] = useState(null);

  const handleInspectFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const t0 = performance.now();
    const digest = await computeSha256(file);
    const ms = Math.max(1, Math.round(performance.now() - t0));
    setHashSample({
      name: file.name,
      size: file.size,
      digest,
      ms,
    });
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-12 w-full space-y-12">
      {/* Hero */}
      <div className="bg-surface-container-lowest rounded-3xl p-8 lg:p-12 shadow-lg">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-low text-tertiary font-label-sm font-semibold">
              <span className="w-2 h-2 rounded-full bg-tertiary animate-pulse" />
              <span>Security &amp; Privacy Whitepaper</span>
            </div>
            <h1 className="font-headline-xl-mobile text-headline-xl-mobile sm:font-headline-xl sm:text-headline-xl font-bold text-on-surface tracking-tight">
              Zero-Knowledge Architecture. <br />
              <span className="text-tertiary">Verified Locally.</span>
            </h1>
            <p className="font-body-lg text-on-surface-variant leading-relaxed">
              Toolora prioritizes cryptographic isolation and client-side execution. Local tools run directly inside your browser runtime using WebAssembly and Web APIs—meaning sensitive files never leave your machine.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                to="/upload-studio"
                className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium shadow-sm transition-colors"
              >
                Launch Local Upload Studio
              </Link>
              <Link
                to="/all-tools-directory?engine=local"
                className="px-5 py-2.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-md font-medium transition-colors"
              >
                View In-Browser Tools
              </Link>
            </div>
          </div>

          {/* Interactive Live Sandbox Monitor & SHA-256 Proof */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-surface-container-low p-6 space-y-4 shadow-inner">
              <div className="flex items-center justify-between">
                <span className="font-label-sm font-mono text-on-surface-variant">
                  LIVE SANDBOX MONITOR
                </span>
                <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed font-label-sm font-semibold">
                  ACTIVE
                </span>
              </div>

              <div className="space-y-2.5 font-body-sm">
                <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                  <span className="text-on-surface font-medium">Data Encryption</span>
                  <span className="font-mono text-tertiary font-semibold text-label-sm">
                    AES-256 GCM
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                  <span className="text-on-surface font-medium">Compliance Standard</span>
                  <span className="font-mono text-primary font-semibold text-label-sm">
                    ISO 27001 / GDPR / CCPA
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                  <span className="text-on-surface font-medium">Storage Model</span>
                  <span className="font-mono text-on-surface-variant font-semibold text-label-sm">
                    Ephemeral RAM
                  </span>
                </div>
              </div>

              {/* Interactive SHA-256 Verifier */}
              <div className="pt-2 border-t border-outline-variant/40">
                <label className="block cursor-pointer p-3 rounded-xl bg-surface-container-lowest border border-dashed border-outline-variant hover:border-primary-container text-center transition-colors">
                  <input type="file" className="hidden" onChange={handleInspectFile} />
                  <span className="font-body-sm font-medium text-primary">
                    Test Local SHA-256 Hasher (0 Bytes Uploaded)
                  </span>
                </label>
                {hashSample && (
                  <div className="mt-3 p-3 rounded-xl bg-surface-container-lowest text-left space-y-1">
                    <div className="flex justify-between font-label-sm text-on-surface-variant">
                      <span className="truncate font-medium text-on-surface">{hashSample.name}</span>
                      <span className="tabular-nums shrink-0">
                        {formatBytes(hashSample.size)} • {hashSample.ms}ms
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-tertiary break-all">
                      {hashSample.digest}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Security Pillars */}
      <section id="privacy" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          {
            icon: 'delete_forever',
            title: 'Auto-Purge in 60 Mins',
            body: 'Transient staging entries carry an automatic 60-minute expiration, and you can invoke Delete Now at any second.',
          },
          {
            icon: 'visibility_off',
            title: 'No AI Model Training',
            body: 'Zero files, metadata, or document snippets are ever harvested, logged, or fed into ML training datasets.',
          },
          {
            icon: 'branding_watermark',
            title: 'No Forced Watermarks',
            body: 'Every PDF and image output remains clean and faithful to your source without promotional stamps.',
          },
          {
            icon: 'devices',
            title: 'Local In-Browser Mode',
            body: 'PDF Merge, Split, Prune, Reorder, Stamp, Image Compression, Resize, WebP, EXIF Stripper, and WAV Trimmer run 100% locally.',
          },
        ].map((card) => (
          <div
            key={card.title}
            className="p-6 rounded-2xl bg-surface-container-lowest shadow-sm space-y-3"
          >
            <div className="w-10 h-10 rounded-xl bg-surface-container-low text-tertiary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">{card.icon}</span>
            </div>
            <h2 className="font-body-lg font-semibold text-on-surface">{card.title}</h2>
            <p className="font-body-sm text-on-surface-variant leading-relaxed">{card.body}</p>
          </div>
        ))}
      </section>

      {/* Compliance & Terms Summary */}
      <section id="compliance" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-6 rounded-2xl bg-surface-container-lowest shadow-sm space-y-3">
          <span className="font-label-sm uppercase text-primary font-semibold">
            Compliance &amp; Audit Posture
          </span>
          <h2 className="font-headline-md font-bold text-on-surface">
            GDPR, CCPA &amp; ISO 27001 Alignment
          </h2>
          <p className="font-body-md text-on-surface-variant leading-relaxed">
            Because browser-sandboxed utilities never transmit file payloads across the wire, data residency remains strictly on the user&apos;s local workstation. For enterprise cloud API workloads, Toolora uses ephemeral RAM-backed worker containers with TLS 1.3 and AES-256 GCM transport isolation.
          </p>
        </div>

        <div id="terms" className="p-6 rounded-2xl bg-surface-container-lowest shadow-sm space-y-3">
          <span className="font-label-sm uppercase text-secondary font-semibold">
            Terms of Service Summary
          </span>
          <h2 className="font-headline-md font-bold text-on-surface">
            Full Ownership of Your Documents
          </h2>
          <p className="font-body-md text-on-surface-variant leading-relaxed">
            You retain 100% intellectual property and ownership over all files processed in Toolora. We claim zero license over uploaded or converted content and do not retain telemetry tied to file names, contents, or cryptographic digests.
          </p>
        </div>
      </section>
    </div>
  );
}

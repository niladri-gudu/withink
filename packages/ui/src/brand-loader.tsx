import * as React from "react";

interface BrandLoaderProps {
  message?: string;
}

export function BrandLoader({ message }: BrandLoaderProps) {
  return (
    <div className="bg-background fixed inset-0 z-[9999] flex flex-col items-center justify-center select-none">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @keyframes loading-progress {
          0% { left: -100%; width: 100%; }
          50% { left: 0%; width: 40%; }
          100% { left: 100%; width: 100%; }
        }
        .animate-progress {
          animation: loading-progress 2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
      `,
        }}
      />
      <div className="flex flex-col items-center gap-6 px-6 text-center">
        <span className="text-foreground font-serif text-4xl font-medium tracking-[-0.04em] select-none sm:text-5xl">
          withink<span className="text-accent">.</span>
        </span>

        <div className="flex flex-col items-center gap-3">
          <div className="bg-border relative h-px w-24 overflow-hidden">
            <div className="bg-accent animate-progress absolute top-0 bottom-0" />
          </div>

          {message && (
            <p className="text-muted-foreground text-readout mt-1">{message}</p>
          )}
        </div>
      </div>
    </div>
  );
}

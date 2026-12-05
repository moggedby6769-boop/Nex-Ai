import React from 'react';

type NEXFloatingDockProps = {
  children: React.ReactNode;
  className?: string;
};

/** Shared fixed-position frame for both NEX navigation modes. */
export function NEXFloatingDock({ children, className = '' }: NEXFloatingDockProps) {
  return (
    <div className={`nex-floating-dock pointer-events-none ${className}`}>
      <div className="nex-floating-dock-content pointer-events-auto">
        {children}
      </div>
    </div>
  );
}

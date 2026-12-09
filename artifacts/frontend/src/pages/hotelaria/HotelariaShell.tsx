import type { ElementType, ReactNode } from "react";
import { HotelariaLayoutContext } from "./HotelariaLayoutContext";
import HotelariaSidebar from "./HotelariaSidebar";

export function HotelariaShell({ children }: { children: ReactNode }) {
  return (
    <HotelariaLayoutContext.Provider value>
      <div className="mx-auto grid w-full min-w-0 max-w-[1680px] gap-4 p-3 sm:gap-6 sm:p-6 lg:grid-cols-[232px_minmax(0,1fr)]">
        <HotelariaSidebar />
        <div className="min-w-0">{children}</div>
      </div>
    </HotelariaLayoutContext.Provider>
  );
}

export function HotelariaPage({ component: Page }: { component: ElementType }) {
  return <HotelariaShell><Page /></HotelariaShell>;
}

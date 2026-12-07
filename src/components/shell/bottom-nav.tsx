"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import {
  LayoutGrid,
  Apple,
  Plus,
  UtensilsCrossed,
  TrendingUp,
} from "lucide-react";
import { SPRING_SNAPPY, triggerHaptic } from "@/lib/motion";

export interface BottomNavProps {
  onOpenQuickActions: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS_LEFT: NavItem[] = [
  { label: "Dashboard", href: "/", icon: LayoutGrid },
  { label: "Food Log", href: "/log", icon: Apple },
];

const NAV_ITEMS_RIGHT: NavItem[] = [
  { label: "Trends", href: "/trends", icon: TrendingUp },
  { label: "Recipes", href: "/recipes", icon: UtensilsCrossed },
];

export function BottomNav({ onOpenQuickActions }: BottomNavProps) {
  const pathname = usePathname() ?? "/";

  const isItemActive = (href: string) => {
    if (href === "/") {
      return pathname === "/";
    }
    return pathname.startsWith(href);
  };

  return (
    <div
      style={{ viewTransitionName: "bottom-chrome" }}
      className="mobile-bottom-chrome fixed bottom-0 left-0 right-0 z-40 pointer-events-none lg:hidden"
    >
      <div className="pointer-events-auto">
        <nav
          data-testid="bottom-nav"
          aria-label="Bottom Navigation"
          className="bg-surface-card border-t border-border pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
        >
          <div className="h-[62px] max-w-2xl mx-auto px-2.5 sm:px-4 flex items-center justify-between gap-1">
          {/* Left Nav items */}
          <div className="flex items-center gap-0.5 flex-1 justify-around min-w-0">
            {NAV_ITEMS_LEFT.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => triggerHaptic(8)}
                  className={`touch-target tactile-press relative flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 rounded-full ${
                    active
                      ? "text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="relative flex items-center justify-center w-12 h-7 rounded-full mb-0.5">
                    <Icon
                      aria-hidden="true"
                      className={`relative z-10 w-[19px] h-[19px] transition-transform duration-200 ${
                        active ? "stroke-[2.25] scale-110" : "stroke-[1.75]"
                      }`}
                    />
                  </span>
                  <span className="text-[10px] sm:text-[11px] tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>

          {/* Volumetric Neutral Liquid Glass Center '+' Action Pill */}
          <div className="px-2 sm:px-4 shrink-0">
            <motion.button
              type="button"
              onClick={onOpenQuickActions}
              aria-label="Open quick actions"
              whileHover={{ scale: 1.05, y: -1.5 }}
              whileTap={{ scale: 0.93 }}
              transition={SPRING_SNAPPY}
              className="group touch-target w-11 h-11 rounded-full liquid-pill-primary flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
            >
              <Plus
                className="w-5 h-5 stroke-[2.5] transition-transform duration-300 group-hover:rotate-90"
                aria-hidden="true"
              />
            </motion.button>
          </div>

          {/* Right Nav items */}
          <div className="flex items-center gap-0.5 flex-1 justify-around min-w-0">
            {NAV_ITEMS_RIGHT.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => triggerHaptic(8)}
                  className={`touch-target tactile-press relative flex flex-col items-center justify-center flex-1 min-w-0 min-h-[44px] py-1.5 rounded-full ${
                    active
                      ? "text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="relative flex items-center justify-center w-12 h-7 rounded-full mb-0.5">
                    <Icon
                      aria-hidden="true"
                      className={`relative z-10 w-[19px] h-[19px] transition-transform duration-200 ${
                        active ? "stroke-[2.25] scale-110" : "stroke-[1.75]"
                      }`}
                    />
                  </span>
                  <span className="text-[10px] sm:text-[11px] tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
          </div>
        </nav>
      </div>
    </div>
  );
}

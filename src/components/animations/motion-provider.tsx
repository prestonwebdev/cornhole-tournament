"use client";

import { MotionConfig } from "motion/react";

/** Honor the OS "Reduce motion" setting for every motion animation. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

const systemTypography = [
  "system-2xs-regular",
  "system-2xs-regular-uppercase",
  "system-2xs-medium",
  "system-2xs-medium-uppercase",
  "system-2xs-semibold-uppercase",
  "system-xs-regular",
  "system-xs-regular-uppercase",
  "system-xs-medium",
  "system-xs-medium-uppercase",
  "system-xs-semibold",
  "system-xs-semibold-uppercase",
  "system-sm-regular",
  "system-sm-medium",
  "system-sm-medium-uppercase",
  "system-sm-semibold",
  "system-sm-semibold-uppercase",
  "system-md-regular",
  "system-md-medium",
  "system-md-semibold",
  "system-md-semibold-uppercase",
  "system-xl-medium",
  "system-xl-semibold",
  "system-kbd",
]

const twMerge = extendTailwindMerge<'typography'>({
  extend: {
    theme: {
      blur: ["panel"],
      shadow: ["card", "card-hover"],
      text: ["compact"],
    },
    classGroups: {
      z: [{ z: ["content", "sticky", "page-header", "sidebar", "floating", "portal"] }],
      typography: systemTypography,
    },
    conflictingClassGroups: {
      typography: ["font-size", "font-weight", "leading", "text-transform"],
      "font-size": ["typography", "leading"],
      "font-weight": ["typography"],
      leading: ["typography"],
      "text-transform": ["typography"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

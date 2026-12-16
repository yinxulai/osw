import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-compact font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] duration-150 ease-out outline-none select-none focus-visible:ring-2 focus-visible:ring-state-accent-solid focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none aria-invalid:ring-2 aria-invalid:ring-destructive/20 motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-components-button-primary-bg text-components-button-primary-text inset-ring-[0.5px] inset-ring-components-button-primary-border hover:bg-components-button-primary-bg-hover active:not-aria-[haspopup]:bg-components-button-primary-bg-active disabled:border-components-button-disabled-border disabled:bg-components-button-disabled-bg disabled:text-components-button-disabled-text disabled:inset-ring-transparent",
        outline:
          "border-components-button-secondary-border bg-components-button-secondary-bg text-components-button-secondary-text hover:border-components-button-secondary-border-hover hover:bg-components-button-secondary-bg-hover active:not-aria-[haspopup]:bg-components-button-secondary-bg-active aria-expanded:border-components-button-secondary-border-hover aria-expanded:bg-components-button-secondary-bg-hover disabled:border-components-button-disabled-border disabled:bg-components-button-disabled-bg disabled:text-components-button-disabled-text",
        secondary:
          "bg-components-button-tertiary-bg text-components-button-tertiary-text hover:bg-components-button-tertiary-bg-hover active:not-aria-[haspopup]:bg-components-button-tertiary-bg-active aria-expanded:bg-components-button-tertiary-bg-hover disabled:border-components-button-disabled-border disabled:bg-components-button-disabled-bg disabled:text-components-button-disabled-text",
        ghost:
          "text-components-button-ghost-text hover:bg-components-button-ghost-bg-hover active:not-aria-[haspopup]:bg-components-button-ghost-bg-active aria-expanded:bg-components-button-ghost-bg-hover disabled:border-components-button-disabled-border disabled:bg-components-button-disabled-bg disabled:text-components-button-disabled-text",
        destructive:
          "bg-components-button-destructive-ghost-bg text-components-button-destructive-ghost-text hover:bg-components-button-destructive-ghost-bg-hover active:not-aria-[haspopup]:bg-components-button-destructive-ghost-bg-active focus-visible:ring-state-destructive-solid disabled:border-components-button-disabled-border disabled:bg-components-button-disabled-bg disabled:text-components-button-disabled-text",
        link:
          "text-primary underline-offset-4 hover:underline active:not-aria-[haspopup]:text-primary/80 disabled:text-text-disabled",
      },
      /*
        尺寸四档按 4px 排开（24 / 28 / 32 / 36），水平内边距跟着档位走（8 / 12 / 12 / 16）：
        矮的按钮留白也要跟着收，否则 28px 高的按钮里字是挤在框上的。
        圆角只在小档位收一格——`rounded-md`（4px）留给 24px 的档位（6px 圆角在 24px 上就是胶囊），
        其余档位继承根上的 `rounded-lg`（6px），与 `Input` / `Select` 同一个圆角刻度。
      */
      size: {
        default:
          "h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-2 px-4 has-data-[icon=inline-end]:pr-3.5 has-data-[icon=inline-start]:pl-3.5",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-7",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      // 默认尺寸与 Input / Select 保持一致（h-8、text-compact）：
      // 表单行里按钮和输入框不等高是最容易看出来的不齐，所以默认值不再取 sm。
      size: "default",
    },
  }
)

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }

/**
 * 必须 `forwardRef`：Radix 的 `asChild` 触发器（`DropdownMenuTrigger` 等）要把 ref
 * 落到真实 DOM 上才拿得到浮层锚点。普通函数组件在 React 18 下接不住 ref，
 * 锚点为空时浮层会被摆到视口外（`translate(0, -200%)`），看起来就是「点了没反应」。
 */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(params, ref) {
  // size 不写参数默认值：写了会盖掉 cva 的 defaultVariants，
  // 于是所有未指定尺寸的按钮都退回 h-7，和 h-8 的 Input / Select 对不齐。
  const { className, variant = "default", size, asChild = false, ...props } = params
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      ref={ref}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
})

export { Button, buttonVariants }

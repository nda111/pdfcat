import { Check } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { ReactNode } from 'react'

type Props<T extends string> = { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; /** the button that opens it */ children: ReactNode }

/** One of several, in a menu a button opens */
export function ChoiceMenu<T extends string>({ label, value, options, onChange, children }: Props<T>) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top" align="start" sideOffset={6} collisionPadding={8} aria-label={label}
          className="bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 min-w-36 origin-(--radix-dropdown-menu-content-transform-origin) rounded-md border p-1 shadow-md"
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(to) => onChange(to as T)}>
            {options.map((o) => (
              <DropdownMenu.RadioItem
                key={o.value} value={o.value} lang={o.value}
                className="focus:bg-accent data-[state=checked]:text-primary flex cursor-default items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-[state=checked]:font-medium"
              >
                {o.label}
                <DropdownMenu.ItemIndicator><Check className="size-4" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

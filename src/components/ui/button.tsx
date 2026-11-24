import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const buttonVariants = cva('ui-button', {
	variants: {
		variant: { default: 'ui-button-default', outline: 'ui-button-outline', ghost: 'ui-button-ghost', destructive: 'ui-button-destructive' },
		size: { default: 'ui-button-md', sm: 'ui-button-sm', icon: 'ui-button-icon' },
	},
	defaultVariants: { variant: 'default', size: 'default' },
})

type Props = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean }

export function Button({ className, variant, size, asChild, ...props }: Props) {
	const Comp = asChild ? Slot : 'button'
	return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />
}

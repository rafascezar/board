import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogTitle = DialogPrimitive.Title
export const DialogDescription = DialogPrimitive.Description

export function DialogContent({ className, children, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
	return <DialogPrimitive.Portal>
		<DialogPrimitive.Overlay className="ui-dialog-overlay" />
		<DialogPrimitive.Content className={cn('ui-dialog-content', className)} {...props}>
			{children}
			<DialogPrimitive.Close className="ui-dialog-close" aria-label="Close"><X size={18} /></DialogPrimitive.Close>
		</DialogPrimitive.Content>
	</DialogPrimitive.Portal>
}

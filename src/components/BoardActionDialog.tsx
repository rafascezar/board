import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'

export function BoardPromptDialog({
	open,
	onOpenChange,
	icon,
	title,
	description,
	label,
	placeholder,
	initialValue = '',
	submitLabel,
	onSubmit,
	onCloseFocus,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	icon: ReactNode
	title: string
	description?: string
	label: string
	placeholder?: string
	initialValue?: string
	submitLabel: string
	onSubmit: (value: string) => void
	onCloseFocus?: () => void
}) {
	const [value, setValue] = useState(initialValue)
	const inputRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		if (!open) return
		setValue(initialValue)
		requestAnimationFrame(() => {
			const input = inputRef.current
			if (!input) return
			input.focus()
			if (initialValue) input.select()
		})
	}, [open, initialValue])

	const trimmed = value.trim()

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="miro-modal whiteboard-dialog board-action-dialog"
				onCloseAutoFocus={(event) => {
					if (!onCloseFocus) return
					event.preventDefault()
					onCloseFocus()
				}}
			>
				<div className="modal-icon">{icon}</div>
				<DialogTitle>{title}</DialogTitle>
				{description ? (
					<DialogDescription>{description}</DialogDescription>
				) : (
					<DialogDescription className="sr-only">{title}</DialogDescription>
				)}
				<form
					onSubmit={(event) => {
						event.preventDefault()
						if (!trimmed) return
						onSubmit(trimmed)
						onOpenChange(false)
					}}
				>
					<label>
						{label}
						<input
							ref={inputRef}
							type="text"
							value={value}
							placeholder={placeholder}
							autoComplete="off"
							spellCheck={false}
							onChange={(event) => setValue(event.target.value)}
						/>
					</label>
					<div className="board-action-dialog-footer">
						<button type="button" className="board-action-cancel" onClick={() => onOpenChange(false)}>
							Cancel
						</button>
						<button type="submit" className="board-action-confirm" disabled={!trimmed}>
							{submitLabel}
						</button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	)
}

export function BoardConfirmDialog({
	open,
	onOpenChange,
	icon,
	title,
	description,
	confirmLabel,
	danger = false,
	onConfirm,
	onCloseFocus,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	icon: ReactNode
	title: string
	description: string
	confirmLabel: string
	danger?: boolean
	onConfirm: () => void
	onCloseFocus?: () => void
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="miro-modal whiteboard-dialog board-action-dialog"
				onCloseAutoFocus={(event) => {
					if (!onCloseFocus) return
					event.preventDefault()
					onCloseFocus()
				}}
			>
				<div className={`modal-icon ${danger ? 'is-danger' : ''}`}>{icon}</div>
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription>{description}</DialogDescription>
				<div className="board-action-dialog-footer">
					<button type="button" className="board-action-cancel" onClick={() => onOpenChange(false)}>
						Cancel
					</button>
					<button
						type="button"
						className={`board-action-confirm ${danger ? 'is-danger' : ''}`}
						onClick={() => {
							onConfirm()
							onOpenChange(false)
						}}
					>
						{confirmLabel}
					</button>
				</div>
			</DialogContent>
		</Dialog>
	)
}

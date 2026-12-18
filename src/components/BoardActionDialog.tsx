import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'

// Explo_04 dialogs (.dlg): title row with the close button, a quiet sentence under it,
// the body, and a footer with small pill buttons. Danger red only on destructive confirms.

export function BoardPromptDialog({
	open,
	onOpenChange,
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
	/** Kept for older callers; Explo_04 dialogs carry no icon tile. */
	icon?: ReactNode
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
				className="x4-dialog is-compact"
				onCloseAutoFocus={(event) => {
					if (!onCloseFocus) return
					event.preventDefault()
					onCloseFocus()
				}}
			>
				<div className="x4-dlg-hd"><DialogTitle>{title}</DialogTitle></div>
				{description ? (
					<DialogDescription className="x4-dlg-sub">{description}</DialogDescription>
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
					<label className="x4-dlg-body x4-dlg-label">
						<span>{label}</span>
						<input
							ref={inputRef}
							className="x4-input"
							type="text"
							value={value}
							placeholder={placeholder}
							autoComplete="off"
							spellCheck={false}
							onChange={(event) => setValue(event.target.value)}
						/>
					</label>
					<div className="x4-dlg-ft">
						<span className="x4-dlg-note" />
						<button type="button" className="x4-btn is-sm" onClick={() => onOpenChange(false)}>
							Cancel
						</button>
						<button type="submit" className="x4-btn is-sm is-primary" disabled={!trimmed}>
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
	title,
	description,
	confirmLabel,
	danger = false,
	onConfirm,
	onCloseFocus,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	/** Kept for older callers; Explo_04 dialogs carry no icon tile. */
	icon?: ReactNode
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
				className="x4-dialog is-compact"
				onCloseAutoFocus={(event) => {
					if (!onCloseFocus) return
					event.preventDefault()
					onCloseFocus()
				}}
			>
				<div className="x4-dlg-hd"><DialogTitle>{title}</DialogTitle></div>
				<DialogDescription className="x4-dlg-sub">{description}</DialogDescription>
				<div className="x4-dlg-ft">
					<span className="x4-dlg-note" />
					<button type="button" className="x4-btn is-sm" onClick={() => onOpenChange(false)}>
						Cancel
					</button>
					<button
						type="button"
						className={`x4-btn is-sm ${danger ? 'is-danger' : 'is-primary'}`}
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
